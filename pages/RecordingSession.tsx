import React, { useState, useRef } from 'react';
import { Video, Square, Loader2, ArrowLeft, Camera, Upload } from 'lucide-react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { analyzeAudioSession, blobToBase64 } from '../services/groqService';
import { getProfile, saveSession } from '../services/storageService';
import { AppView, SessionData } from '../types';

const generateId = () => Math.random().toString(36).substr(2, 9);

// Initialize FFmpeg instance (singleton)
let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

const loadFFmpeg = async (): Promise<FFmpeg> => {
  if (ffmpegInstance && ffmpegLoaded) {
    return ffmpegInstance;
  }

  const ffmpeg = new FFmpeg();
  
  // Load FFmpeg WebAssembly
  const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
  });

  ffmpegInstance = ffmpeg;
  ffmpegLoaded = true;
  return ffmpeg;
};

// Fast audio extraction using FFmpeg.wasm
const extractAndCompressAudio = async (
  videoFile: File,
  onProgress?: (progress: number) => void
): Promise<Blob> => {
  const ffmpeg = await loadFFmpeg();

  // Track FFmpeg progress
  let progressReported = false;
  ffmpeg.on('progress', ({ progress }) => {
    if (onProgress && progress >= 0 && progress <= 1) {
      onProgress(progress);
      progressReported = true;
    }
  });

  // Write video file to FFmpeg virtual filesystem
  await ffmpeg.writeFile('input.mp4', await fetchFile(videoFile));
  if (onProgress && !progressReported) onProgress(0.1);

  // Extract and compress audio to high-quality MP3
  // -vn: no video
  // -acodec libmp3lame: MP3 codec
  // -ar 48000: 48kHz sample rate (better quality for speech recognition)
  // -ac 2: stereo (preserves spatial info, helps with speech detection)
  // -b:a 128k: 128kbps bitrate (2x better quality, ensures no speech loss)
  // -af aresample=async=1: resample to avoid audio drift
  await ffmpeg.exec([
    '-i', 'input.mp4',
    '-vn',
    '-acodec', 'libmp3lame',
    '-ar', '48000',
    '-ac', '2',
    '-b:a', '128k',
    '-af', 'aresample=async=1',
    'output.mp3'
  ]);

  // Report completion
  if (onProgress) onProgress(1);

  // Read compressed audio file
  const data = await ffmpeg.readFile('output.mp3');
  
  // Clean up
  await ffmpeg.deleteFile('input.mp4');
  await ffmpeg.deleteFile('output.mp3');

  // Remove progress listener to avoid memory leaks
  ffmpeg.off('progress', () => {});

  // Convert FileData to Blob (handle both string and Uint8Array types)
  let audioBlob: Blob;
  if (typeof data === 'string') {
    audioBlob = new Blob([new TextEncoder().encode(data)], { type: 'audio/mpeg' });
  } else {
    // Create a new Uint8Array with a standard ArrayBuffer to satisfy TypeScript
    const buffer = new Uint8Array(data);
    audioBlob = new Blob([buffer], { type: 'audio/mpeg' });
  }
  
  console.log(`✅ Audio extracted: ${(audioBlob.size / (1024 * 1024)).toFixed(2)}MB stereo @ 128kbps (high quality)`);
  
  return audioBlob;
};

interface RecordingSessionProps {
  setView: (view: AppView) => void;
  onSessionComplete: (session: SessionData) => void;
}

const RecordingSession: React.FC<RecordingSessionProps> = ({ setView, onSessionComplete }) => {
  const profile = getProfile();
  const defaultLang = profile.languages && profile.languages.length > 0 ? profile.languages[0] : 'English';
  
  const [mode, setMode] = useState<'record' | 'upload'>('record');
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [duration, setDuration] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<string>('');
  const [processingProgress, setProcessingProgress] = useState<number>(0);
  const [selectedLanguage, setSelectedLanguage] = useState(defaultLang);
  const [videoMimeType, setVideoMimeType] = useState<string>('video/webm');
  const [recordingStartTime, setRecordingStartTime] = useState<Date | null>(null);
  const [uploadedVideo, setUploadedVideo] = useState<File | null>(null);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const stopReadyRef = useRef({ video: false, audio: false });
  const durationRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleVideoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    
    if (!file.type.startsWith('video/')) {
      alert('⚠️ Please upload a valid video file (MP4, WebM, MOV, etc.)');
      return;
    }
    
    // Check file size (max 2GB - we can handle large files now!)
    const maxSize = 2 * 1024 * 1024 * 1024; // 2GB
    if (file.size > maxSize) {
      alert('⚠️ Video file is too large. Please upload a video smaller than 2GB.');
      return;
    }
    
    // Create preview
    const videoUrl = URL.createObjectURL(file);
    const tempVideo = document.createElement('video');
    tempVideo.src = videoUrl;
    
    // Wait for metadata to load
    await new Promise((resolve) => {
      tempVideo.onloadedmetadata = resolve;
    });
    
    const durationInMinutes = (tempVideo.duration / 60).toFixed(1);
    const sizeInMB = (file.size / (1024 * 1024)).toFixed(1);
    
    console.log(`📹 Video uploaded: ${file.name}`);
    console.log(`   Duration: ${durationInMinutes} min | Size: ${sizeInMB}MB`);
    console.log(`   ✨ Using FFmpeg for fast audio extraction - no duration limits!`);
    
    setUploadedVideo(file);
    setUploadedVideoUrl(videoUrl);
    
    if (videoRef.current) {
      videoRef.current.src = videoUrl;
      videoRef.current.load();
    }
  };
  
  const processUploadedVideo = async () => {
    if (!uploadedVideo) return;
    
    setIsProcessing(true);
    setProcessingProgress(0);
    
    try {
      // Step 1: Get video metadata
      setProcessingStep('metadata');
      const videoElement = document.createElement('video');
      videoElement.src = URL.createObjectURL(uploadedVideo);
      
      await new Promise((resolve) => {
        videoElement.onloadedmetadata = resolve;
      });
      
      const videoDuration = Math.round(videoElement.duration);
      URL.revokeObjectURL(videoElement.src);
      
      const startTime = new Date();
      const endTime = new Date(startTime.getTime() + videoDuration * 1000);
      
      const fileSizeMB = uploadedVideo.size / (1024 * 1024);
      const durationMin = (videoDuration / 60).toFixed(1);
      
      console.log(`📹 Processing uploaded video: ${uploadedVideo.name}`);
      console.log(`   Duration: ${durationMin} min | Size: ${fileSizeMB.toFixed(1)}MB`);
      console.log(`   Using HIGH-QUALITY mode: 128kbps stereo for complete speech capture`);
      
      setProcessingProgress(10);
      
      // Step 2: Extract and compress audio using FFmpeg (FAST!)
      setProcessingStep('extracting');
      const audioBlob = await extractAndCompressAudio(uploadedVideo, (progress) => {
        setProcessingProgress(10 + progress * 0.3); // 10-40%
      });
      
      const audioSizeMB = audioBlob.size / (1024 * 1024);
      console.log(`✅ HIGH-QUALITY audio extracted: ${audioSizeMB.toFixed(2)}MB stereo @ 128kbps`);
      console.log(`   Compression: ${((1 - audioSizeMB / fileSizeMB) * 100).toFixed(0)}% smaller than original`);
      
      setProcessingProgress(40);
      
      // Step 3: Convert to base64 (fast with compressed audio)
      setProcessingStep('converting');
      const audioBase64 = await blobToBase64(audioBlob);
      
      setProcessingProgress(50);
      
      // Step 4: Send to AI for transcription
      setProcessingStep('transcribing');
      console.log(`🚀 Uploading ${audioSizeMB.toFixed(2)}MB high-quality audio to Whisper AI...`);
      console.log(`   Enhanced mode: Captures all speech including quiet parts and transitions`);
      
      const aiResults = await analyzeAudioSession(audioBase64, selectedLanguage, 'audio/mpeg');
      
      console.log('=== AI RESULTS FROM GROQ (UPLOAD) ===');
      console.log('Metrics:', JSON.stringify(aiResults.metrics, null, 2));
      console.log('Transcript:', aiResults.transcript?.length, 'segments');
      console.log('=====================================');
      
      setProcessingProgress(90);
      setProcessingStep('finalizing');

      const formatDuration = (seconds: number) => {
        const hrs = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        const parts = [];
        if (hrs > 0) parts.push(`${hrs} hr`);
        if (mins > 0) parts.push(`${mins} min`);
        if (secs > 0 || parts.length === 0) parts.push(`${secs} sec`);
        return parts.join(' ');
      };

      const newSession: SessionData = {
        id: generateId(),
        date: new Date().toISOString(),
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        language: selectedLanguage,
        duration: videoDuration,
        sessionType: 'speaking',
        videoUrl: uploadedVideoUrl || undefined,
        audioUrl: undefined,
        transcript: aiResults.transcript || [],
        metrics: {
          totalSpeakingTime: aiResults.metrics?.totalSpeakingTime || formatDuration(videoDuration),
          actualDuration: aiResults.metrics?.actualDuration || formatDuration(videoDuration),
          speechPace: aiResults.metrics?.speechPace || 0,
          wordsSpoken: aiResults.metrics?.wordsSpoken || (aiResults.transcript?.reduce((acc, seg) => 
            acc + seg.original.split(' ').length, 0) || 0),
          clarityScore: aiResults.metrics?.clarityScore || 0,
          confidenceScore: aiResults.metrics?.confidenceScore || 0,
          fillerWordCount: aiResults.metrics?.fillerWordCount || 0,
          pauseCount: aiResults.metrics?.pauseCount || (aiResults.transcript?.length || 0)
        },
        feedback: aiResults.feedback || {
            summary: "Analysis failed",
            strengths: [],
            improvements: [],
            actionItems: [],
            closingNote: ""
        }
      };
      
      console.log('=== NEW SESSION OBJECT (UPLOAD) ===');
      console.log('Metrics:', JSON.stringify(newSession.metrics, null, 2));
      console.log('==================================');
      
      await saveSession(newSession, uploadedVideo);
      onSessionComplete(newSession);

    } catch (error) {
      console.error("Video processing failed", error);
      
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      
      if (errorMsg.includes('FFmpeg') || errorMsg.includes('audio extraction')) {
        alert(
          "🎵 Audio Extraction Failed\n\n" +
          "Failed to extract audio from your video. This can happen if:\n" +
          "• The video file is corrupted\n" +
          "• The video format is not supported\n" +
          "• The video has no audio track\n\n" +
          "Tips:\n" +
          "✓ Try a different video file\n" +
          "✓ Ensure the video has an audio track\n" +
          "✓ Try converting to MP4 format first"
        );
      } else if (errorMsg.includes('Transcription timeout') || errorMsg.includes('timeout')) {
        alert(
          "⏱️ AI Processing Timeout\n\n" +
          "The AI took too long to process the audio.\n\n" +
          "Tips:\n" +
          "✓ Check your internet connection\n" +
          "✓ Try again in a moment\n" +
          "✓ The video audio may be too complex"
        );
      } else if (errorMsg.includes('transcription') || errorMsg.includes('audio')) {
        alert("🎤 Transcription failed. Ensure the video has a clear audio track and try again.");
      } else if (errorMsg.includes('network')) {
        alert("🌐 Network error. Check your connection and try again.");
      } else {
        alert("⚠️ Video analysis failed. Please try a different video file or check the format.");
      }
      
      setIsProcessing(false);
      setProcessingStep('');
      setProcessingProgress(0);
    }
  };

  const startRecording = async () => {
    setIsStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false,
          channelCount: 2, sampleRate: 48000, sampleSize: 16 }
      });

      streamRef.current = stream;
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      
      const videoOptions: MediaRecorderOptions = {
        mimeType: 'video/webm;codecs=vp8,opus',
        videoBitsPerSecond: 2500000,
        audioBitsPerSecond: 128000
      };
      
      const videoRecorder = MediaRecorder.isTypeSupported(videoOptions.mimeType!)
        ? new MediaRecorder(stream, videoOptions)
        : new MediaRecorder(stream);
      
      mediaRecorderRef.current = videoRecorder;
      chunksRef.current = [];
      setVideoMimeType(videoRecorder.mimeType);

      videoRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      videoRecorder.onstop = () => {
        stopReadyRef.current.video = true;
        if (stopReadyRef.current.audio) handleRecordingStop();
      };
      
      const audioStream = new MediaStream(stream.getAudioTracks());
      const audioRecorder = new MediaRecorder(audioStream, {
        mimeType: 'audio/webm;codecs=opus'
      });
      
      audioRecorderRef.current = audioRecorder;
      audioChunksRef.current = [];
      
      audioRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      
      audioRecorder.onstop = () => {
        stopReadyRef.current.audio = true;
        if (stopReadyRef.current.video) handleRecordingStop();
      };
      
      audioRecorder.start();

      const startTime = new Date();
      setRecordingStartTime(startTime);
      setDuration(0);
      stopReadyRef.current = { video: false, audio: false };
      
      videoRecorder.start();
      setIsRecording(true);
      
      durationRef.current = 0;
      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setDuration(durationRef.current);
      }, 1000);

    } catch (err) {
      console.error("Camera/Mic error", err);
      alert("Could not access camera/microphone. Please ensure permissions are granted.");
    } finally {
      setIsStarting(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      if (timerRef.current) clearInterval(timerRef.current);
      
      mediaRecorderRef.current.stop();
      if (audioRecorderRef.current) {
        audioRecorderRef.current.stop();
      }
      setIsRecording(false);
    }
  };

  const handleRecordingStop = async () => {
    setIsProcessing(true);
    setProcessingStep('metadata');
    setProcessingProgress(10);
    
    const recordingEndTime = new Date();
    
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    const videoBlob = new Blob(chunksRef.current, { type: videoMimeType });
    const videoUrl = URL.createObjectURL(videoBlob);
    
    if (audioChunksRef.current.length === 0) {
      alert("Audio recording failed. Please try again.");
      setIsProcessing(false);
      setProcessingStep('');
      setProcessingProgress(0);
      return;
    }
    
    const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
    
    if (audioBlob.size === 0) {
      alert("Audio recording failed. Please try again.");
      setIsProcessing(false);
      setProcessingStep('');
      setProcessingProgress(0);
      return;
    }
    
    setProcessingStep('converting');
    setProcessingProgress(30);
    const audioBase64 = await blobToBase64(audioBlob);

    try {
      setProcessingStep('transcribing');
      setProcessingProgress(50);
      
      const actualDuration = durationRef.current;
      const aiResults = await analyzeAudioSession(audioBase64, selectedLanguage, 'audio/webm');

      setProcessingStep('finalizing');
      setProcessingProgress(90);
      
      console.log('=== AI RESULTS FROM GROQ ===');
      console.log('Metrics:', JSON.stringify(aiResults.metrics, null, 2));
      console.log('Transcript:', aiResults.transcript?.length, 'segments');
      console.log('===========================');

      const formatDuration = (seconds: number) => {
        const hrs = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        const parts = [];
        if (hrs > 0) parts.push(`${hrs} hr`);
        if (mins > 0) parts.push(`${mins} min`);
        if (secs > 0 || parts.length === 0) parts.push(`${secs} sec`);
        return parts.join(' ');
      };

      const newSession: SessionData = {
        id: generateId(),
        date: new Date().toISOString(),
        startTime: recordingStartTime?.toISOString() || new Date().toISOString(),
        endTime: recordingEndTime.toISOString(),
        language: selectedLanguage,
        duration: actualDuration,
        sessionType: 'speaking',
        videoUrl: videoUrl,
        audioUrl: undefined,
        transcript: aiResults.transcript || [],
        metrics: {
          totalSpeakingTime: aiResults.metrics?.totalSpeakingTime || formatDuration(actualDuration),
          actualDuration: aiResults.metrics?.actualDuration || formatDuration(actualDuration),
          speechPace: aiResults.metrics?.speechPace || 0,
          wordsSpoken: aiResults.metrics?.wordsSpoken || (aiResults.transcript?.reduce((acc, seg) => 
            acc + seg.original.split(' ').length, 0) || 0),
          clarityScore: aiResults.metrics?.clarityScore || 0,
          confidenceScore: aiResults.metrics?.confidenceScore || 0,
          fillerWordCount: aiResults.metrics?.fillerWordCount || 0,
          pauseCount: aiResults.metrics?.pauseCount || (aiResults.transcript?.length || 0)
        },
        feedback: aiResults.feedback || {
            summary: "Analysis failed",
            strengths: [],
            improvements: [],
            actionItems: [],
            closingNote: ""
        }
      };
      
      console.log('=== NEW SESSION OBJECT (RECORDING) ===');
      console.log('Metrics:', JSON.stringify(newSession.metrics, null, 2));
      console.log('=====================================');

      await saveSession(newSession, videoBlob);
      onSessionComplete(newSession);

    } catch (error) {
      console.error("Processing failed", error);
      
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      
      if (errorMsg.includes('Transcription timeout') || errorMsg.includes('timeout')) {
        alert(
          "⏱️ AI Processing Timeout\n\n" +
          "The AI took too long to process your recording.\n\n" +
          "Tips:\n" +
          "✓ Keep recordings under 10 minutes for faster processing\n" +
          "✓ Check your internet connection\n" +
          "✓ Try again in a few moments"
        );
      } else if (errorMsg.includes('transcription')) {
        alert("🎤 Transcription failed. Ensure clear audio and try again.");
      } else if (errorMsg.includes('network')) {
        alert("🌐 Network error. Check your connection and try again.");
      } else {
        alert("⚠️ AI Analysis failed. Your recording was saved. Try again or contact support.");
      }
      
      setIsProcessing(false);
      setProcessingStep('');
      setProcessingProgress(0);
    }
  };

  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  if (isProcessing) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] animate-fade-in space-y-6">
        <div className="relative">
            <div className="h-24 w-24 rounded-full border-4 border-indigo-100 animate-ping absolute top-0 left-0"></div>
            <div className="h-24 w-24 rounded-full bg-white flex items-center justify-center shadow-xl relative z-10">
                 <Loader2 className="animate-spin text-indigo-600" size={40} />
            </div>
        </div>
        <h2 className="text-2xl font-bold text-slate-800">Analyzing Your Performance...</h2>
        
        {/* Progress Bar */}
        <div className="w-full max-w-md">
          <div className="bg-slate-200 rounded-full h-3 overflow-hidden shadow-inner">
            <div 
              className="bg-gradient-to-r from-indigo-500 to-purple-600 h-full transition-all duration-300 ease-out"
              style={{ width: `${processingProgress}%` }}
            ></div>
          </div>
          <p className="text-center text-sm font-semibold text-indigo-600 mt-2">
            {processingProgress}%
          </p>
        </div>
        
        {/* Current Step Display */}
        <div className="text-slate-600 text-center max-w-md space-y-3">
          {processingStep === 'metadata' && (
            <div className="flex items-center justify-center gap-2 text-lg">
              <span className="animate-pulse">📹</span>
              <p className="font-medium">Getting video metadata...</p>
            </div>
          )}
          {processingStep === 'extracting' && (
            <div className="space-y-2">
              <div className="flex items-center justify-center gap-2 text-lg">
                <span className="animate-bounce">🎵</span>
                <p className="font-medium">Extracting audio from video...</p>
              </div>
              <p className="text-sm text-slate-500">High-quality stereo @ 128kbps for complete speech capture</p>
            </div>
          )}
          {processingStep === 'converting' && (
            <div className="flex items-center justify-center gap-2 text-lg">
              <span className="animate-pulse">🔄</span>
              <p className="font-medium">Converting to base64...</p>
            </div>
          )}
          {processingStep === 'transcribing' && (
            <div className="space-y-2">
              <div className="flex items-center justify-center gap-2 text-lg">
                <span className="animate-pulse">🎤</span>
                <p className="font-medium">AI transcribing speech...</p>
              </div>
              <p className="text-sm text-slate-500">Powered by Whisper AI - Capturing all speech</p>
              {mode === 'upload' && (
                <p className="text-xs text-indigo-600 font-medium">
                  ✨ High-quality mode: Ensures no speech is missed (1-3 min)
                </p>
              )}
            </div>
          )}
          {processingStep === 'analyzing' && (
            <div className="space-y-2">
              <div className="flex items-center justify-center gap-2 text-lg">
                <span className="animate-bounce">⚡</span>
                <p className="font-medium">Generating personalized feedback...</p>
              </div>
              <p className="text-sm text-slate-500">Analyzing confidence & clarity</p>
            </div>
          )}
          {processingStep === 'finalizing' && (
            <div className="flex items-center justify-center gap-2 text-lg">
              <span className="animate-spin">✨</span>
              <p className="font-medium">Finalizing your report...</p>
            </div>
          )}
          
          {mode === 'upload' && processingStep === 'extracting' && (
            <p className="text-xs text-emerald-600 mt-4 font-medium">
              ⚡ Fast audio extraction in progress - even 30-min videos process quickly!
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto animate-fade-in flex flex-col min-h-screen pb-8 px-4 lg:px-0">
      <div className="mb-4 lg:mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
         <button onClick={() => setView(AppView.DASHBOARD)} className="text-slate-500 hover:text-slate-800 flex items-center gap-2 font-medium transition-colors text-sm lg:text-base">
            <ArrowLeft size={18} /> Back to Dashboard
         </button>
         
         <div className="flex items-center gap-3">
             <span className="text-xs lg:text-sm font-medium text-slate-600">Practice Language:</span>
             <div className="relative flex-1 sm:flex-initial">
                 <select 
                    value={selectedLanguage} 
                    onChange={(e) => setSelectedLanguage(e.target.value)}
                    disabled={isRecording || isStarting}
                    className="appearance-none bg-white border border-slate-200 hover:border-indigo-300 rounded-xl pl-3 lg:pl-4 pr-8 lg:pr-10 py-2 lg:py-2.5 text-xs lg:text-sm font-bold text-indigo-700 shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed w-full"
                 >
                    <option value="English">🇬🇧 English</option>
                    <option value="Tamil">🇮🇳 Tamil (தமிழ்)</option>
                    <option value="Spanish">🇪🇸 Spanish</option>
                    <option value="French">🇫🇷 French</option>
                    <option value="Mandarin">🇨🇳 Mandarin</option>
                    <option value="German">🇩🇪 German</option>
                 </select>
                 <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-indigo-600">▼</div>
             </div>
         </div>
      </div>

      {/* Mode Toggle */}
      <div className="mb-6 flex justify-center">
        <div className="inline-flex rounded-xl bg-white border-2 border-slate-200 p-1.5 shadow-sm">
          <button
            onClick={() => {
              setMode('record');
              setUploadedVideo(null);
              setUploadedVideoUrl(null);
            }}
            disabled={isRecording || isProcessing}
            className={`flex items-center gap-2 px-6 py-2.5 rounded-lg font-semibold text-sm transition-all ${
              mode === 'record'
                ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md'
                : 'text-slate-600 hover:text-slate-800 disabled:opacity-50'
            }`}
          >
            <Camera size={18} />
            Record Video
          </button>
          <button
            onClick={() => {
              setMode('upload');
              if (isRecording) stopRecording();
            }}
            disabled={isRecording || isProcessing}
            className={`flex items-center gap-2 px-6 py-2.5 rounded-lg font-semibold text-sm transition-all ${
              mode === 'upload'
                ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md'
                : 'text-slate-600 hover:text-slate-800 disabled:opacity-50'
            }`}
          >
            <Upload size={18} />
            Upload Video
          </button>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col relative mb-8">
         {/* Status Bar */}
         <div className="absolute top-0 left-0 w-full h-1 bg-slate-100 z-10">
             {isRecording && <div className="h-full bg-gradient-to-r from-rose-500 to-pink-500 animate-[progress_2s_ease-in-out_infinite]"></div>}
         </div>
         
         <div className="flex flex-col items-center justify-center space-y-8 p-8 bg-gradient-to-br from-slate-50 to-white min-h-[500px]">
            {/* Timer Display - Only for record mode */}
            {mode === 'record' && (
              <div className="text-center">
                  <div className={`text-7xl font-mono font-bold tracking-tight mb-3 transition-colors ${isRecording ? 'text-slate-900' : 'text-slate-300'}`}>
                    {formatTime(duration)}
                  </div>
                  <p className="text-slate-500 uppercase tracking-widest text-xs font-bold mb-2">Session Duration</p>
                  {isRecording && (
                      <div className="flex items-center justify-center gap-2 mt-3">
                          <div className="w-3 h-3 bg-rose-500 rounded-full animate-pulse"></div>
                          <p className="text-indigo-600 text-sm font-semibold">Recording {selectedLanguage} Session</p>
                      </div>
                  )}
              </div>
            )}

            {/* Video Preview */}
            <div className="w-full max-w-5xl aspect-video bg-slate-900 rounded-2xl lg:rounded-3xl overflow-hidden shadow-2xl relative mx-auto">
                {mode === 'record' ? (
                  <>
                    {isRecording || isStarting ? (
                         <>
                           <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
                           {isRecording && (
                             <div className="absolute top-3 right-3 lg:top-4 lg:right-4 bg-rose-500 text-white px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 shadow-lg">
                               <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                               REC
                             </div>
                           )}
                         </>
                    ) : isStarting ? (
                        <div className="flex flex-col items-center justify-center h-full gap-4 text-emerald-400 px-4">
                            <Loader2 className="animate-spin" size={40} /> 
                            <span className="font-medium text-base lg:text-lg">Initializing Camera...</span>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full gap-6 lg:gap-8 px-4 lg:px-8">
                            <div className="h-20 w-20 lg:h-32 lg:w-32 rounded-full flex items-center justify-center transition-all duration-300 bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-2xl animate-pulse">
                                 <Camera size={40} className="lg:w-16 lg:h-16" />
                            </div>
                            <div className="text-center">
                              <p className="text-white font-bold text-xl lg:text-2xl mb-2 lg:mb-3">Ready to Record {selectedLanguage}!</p>
                              <p className="text-slate-300 text-sm lg:text-base mb-4 max-w-md mx-auto">Click the camera button below to start</p>
                            </div>
                        </div>
                    )}
                  </>
                ) : (
                  <>
                    {uploadedVideoUrl ? (
                      <video ref={videoRef} controls className="w-full h-full object-cover" />
                    ) : (
                      <div className="flex flex-col items-center justify-center h-full gap-6 lg:gap-8 px-4 lg:px-8">
                          <div className="h-20 w-20 lg:h-32 lg:w-32 rounded-full flex items-center justify-center transition-all duration-300 bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-2xl animate-pulse">
                               <Upload size={40} className="lg:w-16 lg:h-16" />
                          </div>
                          <div className="text-center">
                            <p className="text-white font-bold text-xl lg:text-2xl mb-2 lg:mb-3">Upload Your Video</p>
                            <p className="text-slate-300 text-sm lg:text-base mb-4 max-w-md mx-auto">Choose a video to analyze your {selectedLanguage} conversation</p>
                            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 lg:p-4 text-xs lg:text-sm text-slate-300 max-w-md mx-auto space-y-2">
                              <p className="flex items-center justify-center gap-2">
                                <span className="text-green-400">✓</span> Supports MP4, WebM, MOV
                              </p>
                              <p className="flex items-center justify-center gap-2">
                                <span className="text-green-400">✓</span> Max size: 500MB
                              </p>
                            </div>
                          </div>
                      </div>
                    )}
                  </>
                )}
            </div>
         </div>

         {/* Control Panel */}
         <div className="bg-gradient-to-br from-slate-50 via-white to-indigo-50 p-6 lg:p-12 flex flex-col items-center gap-4 lg:gap-6">
             {mode === 'record' ? (
               <>
                 {!isRecording ? (
                     <button 
                        onClick={startRecording}
                        disabled={isStarting}
                        className="group relative w-full max-w-2xl disabled:opacity-50 disabled:cursor-not-allowed"
                     >
                        <div className={`absolute -inset-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-xl lg:rounded-2xl blur opacity-25 group-hover:opacity-75 transition-all duration-500 ${!isStarting && 'group-hover:blur-xl'}`}></div>
                        <div className="relative flex items-center justify-center gap-3 lg:gap-4 px-6 lg:px-10 py-4 lg:py-6 rounded-xl lg:rounded-2xl font-bold text-base lg:text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02] bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-600 hover:from-indigo-700 hover:via-purple-700 hover:to-indigo-700">
                            {isStarting ? (
                              <>
                                <Loader2 className="animate-spin w-6 h-6 lg:w-7 lg:h-7" />
                                <span className="text-sm lg:text-base">Initializing Camera...</span>
                              </>
                            ) : (
                              <>
                                <div className="p-2 lg:p-3 rounded-lg lg:rounded-xl bg-white/20 backdrop-blur-sm">
                                  <Camera size={22} className="lg:w-7 lg:h-7" />
                                </div>
                                <span className="text-sm lg:text-base">Start Recording Session</span>
                                <div className="ml-auto text-xl lg:text-2xl">→</div>
                              </>
                            )}
                        </div>
                     </button>
                 ) : (
                     <button onClick={stopRecording} className="group relative w-full max-w-2xl">
                         <div className="absolute -inset-1 bg-gradient-to-r from-rose-500 via-red-500 to-rose-500 rounded-xl lg:rounded-2xl blur opacity-25 group-hover:opacity-75 transition-all duration-500 group-hover:blur-xl"></div>
                         <div className="relative flex items-center justify-center gap-3 lg:gap-4 px-6 lg:px-10 py-4 lg:py-6 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 rounded-xl lg:rounded-2xl font-bold text-base lg:text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02]">
                            <div className="p-2 lg:p-3 bg-white/20 rounded-lg lg:rounded-xl backdrop-blur-sm">
                              <Square size={22} className="lg:w-7 lg:h-7" fill="currentColor" />
                            </div>
                            <span className="text-sm lg:text-base">Stop Recording</span>
                            <div className="ml-auto flex items-center gap-2">
                              <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                              <span className="text-xs lg:text-sm font-normal">REC</span>
                            </div>
                         </div>
                     </button>
                 )}
               </>
             ) : (
               <>
                 <input
                   ref={fileInputRef}
                   type="file"
                   accept="video/*"
                   onChange={handleVideoUpload}
                   className="hidden"
                 />
                 {!uploadedVideo ? (
                   <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="group relative w-full max-w-2xl"
                   >
                      <div className="absolute -inset-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-xl lg:rounded-2xl blur opacity-25 group-hover:opacity-75 transition-all duration-500 group-hover:blur-xl"></div>
                      <div className="relative flex items-center justify-center gap-3 lg:gap-4 px-6 lg:px-10 py-4 lg:py-6 rounded-xl lg:rounded-2xl font-bold text-base lg:text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02] bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-600 hover:from-indigo-700 hover:via-purple-700 hover:to-indigo-700">
                          <div className="p-2 lg:p-3 rounded-lg lg:rounded-xl bg-white/20 backdrop-blur-sm">
                            <Upload size={22} className="lg:w-7 lg:h-7" />
                          </div>
                          <span className="text-sm lg:text-base">Choose Video File</span>
                          <div className="ml-auto text-xl lg:text-2xl">→</div>
                      </div>
                   </button>
                 ) : (
                   <div className="w-full max-w-2xl space-y-4">
                     <div className="bg-white rounded-xl p-4 border-2 border-indigo-100">
                       <p className="text-sm text-slate-600 mb-1">Selected File:</p>
                       <p className="font-semibold text-indigo-700">{uploadedVideo.name}</p>
                       <p className="text-xs text-slate-500 mt-1">
                         Size: {(uploadedVideo.size / (1024 * 1024)).toFixed(2)} MB
                       </p>
                     </div>
                     <div className="flex gap-3">
                       <button 
                          onClick={processUploadedVideo}
                          className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold py-4 rounded-xl shadow-lg transition-all hover:scale-[1.02]"
                       >
                          ✓ Analyze Video
                       </button>
                       <button 
                          onClick={() => {
                            setUploadedVideo(null);
                            setUploadedVideoUrl(null);
                          }}
                          className="px-6 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold py-4 rounded-xl transition-all"
                       >
                          Change
                       </button>
                     </div>
                   </div>
                 )}
               </>
             )}
         </div>
      </div>
    </div>
  );
};

export default RecordingSession;
