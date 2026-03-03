import React, { useState, useRef } from 'react';
import { Square, Loader2, ArrowLeft, Camera, Upload } from 'lucide-react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { analyzeAudioSession, blobToBase64 } from '../services/groqService';
import { getProfile, saveSession } from '../services/storageService';
import { AppView, SessionData } from '../types';
import AudioVisualizer from '../components/AudioVisualizer';

const generateId = () => Math.random().toString(36).substr(2, 9);

// ─── FFmpeg singleton (audio extraction for uploaded videos) ──────────────────
let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

const loadFFmpeg = async (): Promise<FFmpeg> => {
  if (ffmpegInstance && ffmpegLoaded) return ffmpegInstance;
  const ffmpeg = new FFmpeg();
  const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
  });
  ffmpegInstance = ffmpeg;
  ffmpegLoaded = true;
  return ffmpeg;
};

const extractAndCompressAudio = async (
  videoFile: File,
  onProgress?: (progress: number) => void
): Promise<Blob> => {
  const ffmpeg = await loadFFmpeg();
  ffmpeg.on('progress', ({ progress }) => {
    if (onProgress && progress >= 0 && progress <= 1) onProgress(progress);
  });
  await ffmpeg.writeFile('input.mp4', await fetchFile(videoFile));
  await ffmpeg.exec([
    '-i', 'input.mp4',
    '-vn', '-acodec', 'libmp3lame',
    '-ar', '48000', '-ac', '2', '-b:a', '128k',
    '-af', 'aresample=async=1',
    'output.mp3',
  ]);
  const data = await ffmpeg.readFile('output.mp3');
  await ffmpeg.deleteFile('input.mp4');
  await ffmpeg.deleteFile('output.mp3');
  ffmpeg.off('progress', () => {});
  const blob =
    typeof data === 'string'
      ? new Blob([new TextEncoder().encode(data)], { type: 'audio/mpeg' })
      : new Blob([new Uint8Array(data)], { type: 'audio/mpeg' });
  console.log(`✅ Audio extracted: ${(blob.size / 1024 / 1024).toFixed(2)}MB`);
  return blob;
};

// ─── Props ────────────────────────────────────────────────────────────────────
interface RecordingSessionProps {
  setView: (view: AppView) => void;
  onSessionComplete: (session: SessionData) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────
const RecordingSession: React.FC<RecordingSessionProps> = ({
  setView,
  onSessionComplete,
}) => {
  const profile = getProfile();
  const defaultLang =
    profile.languages?.length > 0 ? profile.languages[0] : 'English';

  const [mode, setMode] = useState<'record' | 'upload'>('record');
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [duration, setDuration] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState('');
  const [processingProgress, setProcessingProgress] = useState(0);
  const [selectedLanguage, setSelectedLanguage] = useState(defaultLang);
  const [videoMimeType, setVideoMimeType] = useState('video/webm');
  const [recordingStartTime, setRecordingStartTime] = useState<Date | null>(null);
  const [uploadedVideo, setUploadedVideo] = useState<File | null>(null);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const stopReadyRef = useRef({ video: false, audio: false });
  const durationRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Progress helper ───────────────────────────────────────────────────────
  const handleProgress = (step: string, pct: number) => {
    setProcessingStep(step);
    setProcessingProgress(Math.round(pct));
  };

  // ── Upload flow ───────────────────────────────────────────────────────────
  const handleVideoUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      alert('⚠️ Please upload a valid video file (MP4, WebM, MOV, etc.)');
      return;
    }
    if (file.size > 2 * 1024 * 1024 * 1024) {
      alert('⚠️ Video file is too large. Please upload a video smaller than 2 GB.');
      return;
    }
    const videoUrl = URL.createObjectURL(file);
    const tempVideo = document.createElement('video');
    tempVideo.src = videoUrl;
    await new Promise((res) => { tempVideo.onloadedmetadata = res; });
    setUploadedVideo(file);
    setUploadedVideoUrl(videoUrl);
    if (videoRef.current) { videoRef.current.src = videoUrl; videoRef.current.load(); }
  };

  const processUploadedVideo = async () => {
    if (!uploadedVideo) return;
    setIsProcessing(true);
    setProcessingProgress(0);

    try {
      // Get duration
      handleProgress('Getting video info…', 3);
      const tempEl = document.createElement('video');
      tempEl.src = URL.createObjectURL(uploadedVideo);
      await new Promise((res) => { tempEl.onloadedmetadata = res; });
      const videoDuration = Math.round(tempEl.duration);
      URL.revokeObjectURL(tempEl.src);

      const startTime = new Date();
      const endTime = new Date(startTime.getTime() + videoDuration * 1000);

      // Extract audio
      handleProgress('Extracting audio from video…', 5);
      const audioBlob = await extractAndCompressAudio(uploadedVideo, (p) => {
        handleProgress('Extracting audio from video…', 5 + p * 5);
      });

      // Pass to the unified analyzeAudioSession (handles chunking internally)
      const audioBase64 = await blobToBase64(audioBlob);

      const aiResults = await analyzeAudioSession(
        audioBase64,
        selectedLanguage,
        'audio/mpeg',
        handleProgress       // ← progress forwarded to groqService
      );

      const fmtDur = (s: number) => {
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        const p = [];
        if (h > 0) p.push(`${h} hr`);
        if (m > 0) p.push(`${m} min`);
        if (sec > 0 || p.length === 0) p.push(`${sec} sec`);
        return p.join(' ');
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
          totalSpeakingTime: aiResults.metrics?.totalSpeakingTime || fmtDur(videoDuration),
          actualDuration: aiResults.metrics?.actualDuration || fmtDur(videoDuration),
          speechPace: aiResults.metrics?.speechPace || 0,
          wordsSpoken: aiResults.metrics?.wordsSpoken ||
            (aiResults.transcript?.reduce((a, s) => a + s.original.split(' ').length, 0) || 0),
          clarityScore: aiResults.metrics?.clarityScore || 0,
          confidenceScore: aiResults.metrics?.confidenceScore || 0,
          fillerWordCount: aiResults.metrics?.fillerWordCount || 0,
          pauseCount: aiResults.metrics?.pauseCount || aiResults.transcript?.length || 0,
        },
        feedback: aiResults.feedback || {
          summary: 'Analysis failed', strengths: [], improvements: [],
          actionItems: [], closingNote: '',
        },
        wordBuckets: aiResults.wordBuckets,
      };

      await saveSession(newSession, uploadedVideo);
      onSessionComplete(newSession);
    } catch (error: any) {
      console.error('Video processing failed', error);
      const msg = error?.message || '';
      if (msg.includes('FFmpeg') || msg.includes('audio extraction')) {
        alert('🎵 Audio extraction failed. Make sure the video has an audio track and try again.');
      } else if (msg.includes('timeout')) {
        alert('⏱️ Processing timed out. Check your internet connection and try again.');
      } else {
        alert('⚠️ Video analysis failed. Please try a different file or format.');
      }
      setIsProcessing(false);
      setProcessingStep('');
      setProcessingProgress(0);
    }
  };

  // ── Record flow ───────────────────────────────────────────────────────────
  const startRecording = async () => {
    setIsStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: {
          echoCancellation: false, noiseSuppression: false,
          autoGainControl: false, channelCount: 2,
          sampleRate: 48000, sampleSize: 16,
        },
      });

      streamRef.current = stream;
      setLiveStream(stream);
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play(); }

      const videoOptions: MediaRecorderOptions = {
        mimeType: 'video/webm;codecs=vp8,opus',
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000,
      };
      const videoRecorder = MediaRecorder.isTypeSupported(videoOptions.mimeType!)
        ? new MediaRecorder(stream, videoOptions)
        : new MediaRecorder(stream);

      mediaRecorderRef.current = videoRecorder;
      chunksRef.current = [];
      setVideoMimeType(videoRecorder.mimeType);
      videoRecorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      videoRecorder.onstop = () => {
        stopReadyRef.current.video = true;
        if (stopReadyRef.current.audio) handleRecordingStop();
      };

      const audioRecorder = new MediaRecorder(
        new MediaStream(stream.getAudioTracks()),
        { mimeType: 'audio/webm;codecs=opus' }
      );
      audioRecorderRef.current = audioRecorder;
      audioChunksRef.current = [];
      audioRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      audioRecorder.onstop = () => {
        stopReadyRef.current.audio = true;
        if (stopReadyRef.current.video) handleRecordingStop();
      };
      audioRecorder.start();

      setRecordingStartTime(new Date());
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
      console.error('Camera/Mic error', err);
      alert('Could not access camera/microphone. Please ensure permissions are granted.');
    } finally {
      setIsStarting(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      if (timerRef.current) clearInterval(timerRef.current);
      mediaRecorderRef.current.stop();
      audioRecorderRef.current?.stop();
      setIsRecording(false);
      setLiveStream(null);
    }
  };

  const handleRecordingStop = async () => {
    setIsProcessing(true);
    const recordingEndTime = new Date();
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;

    const videoBlob = new Blob(chunksRef.current, { type: videoMimeType });
    const videoUrl = URL.createObjectURL(videoBlob);

    if (!audioChunksRef.current.length) {
      alert('Audio recording failed. Please try again.');
      setIsProcessing(false); return;
    }
    const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
    if (!audioBlob.size) {
      alert('Audio recording failed. Please try again.');
      setIsProcessing(false); return;
    }

    handleProgress('Converting audio…', 5);
    const audioBase64 = await blobToBase64(audioBlob);

    try {
      const actualDuration = durationRef.current;

      const aiResults = await analyzeAudioSession(
        audioBase64,
        selectedLanguage,
        'audio/webm',
        handleProgress     // ← progress forwarded to groqService
      );

      const fmtDur = (s: number) => {
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        const p = [];
        if (h > 0) p.push(`${h} hr`);
        if (m > 0) p.push(`${m} min`);
        if (sec > 0 || p.length === 0) p.push(`${sec} sec`);
        return p.join(' ');
      };

      const newSession: SessionData = {
        id: generateId(),
        date: new Date().toISOString(),
        startTime: recordingStartTime?.toISOString() || new Date().toISOString(),
        endTime: recordingEndTime.toISOString(),
        language: selectedLanguage,
        duration: actualDuration,
        sessionType: 'speaking',
        videoUrl,
        audioUrl: undefined,
        transcript: aiResults.transcript || [],
        metrics: {
          totalSpeakingTime: aiResults.metrics?.totalSpeakingTime || fmtDur(actualDuration),
          actualDuration: aiResults.metrics?.actualDuration || fmtDur(actualDuration),
          speechPace: aiResults.metrics?.speechPace || 0,
          wordsSpoken: aiResults.metrics?.wordsSpoken ||
            (aiResults.transcript?.reduce((a, s) => a + s.original.split(' ').length, 0) || 0),
          clarityScore: aiResults.metrics?.clarityScore || 0,
          confidenceScore: aiResults.metrics?.confidenceScore || 0,
          fillerWordCount: aiResults.metrics?.fillerWordCount || 0,
          pauseCount: aiResults.metrics?.pauseCount || aiResults.transcript?.length || 0,
        },
        feedback: aiResults.feedback || {
          summary: 'Analysis failed', strengths: [], improvements: [],
          actionItems: [], closingNote: '',
        },
        wordBuckets: aiResults.wordBuckets,
      };

      await saveSession(newSession, videoBlob);
      onSessionComplete(newSession);
    } catch (error: any) {
      console.error('Processing failed', error);
      const msg = error?.message || '';
      alert(msg.includes('timeout')
        ? '⏱️ Analysis timed out. Check your connection and try again.'
        : '⚠️ Analysis failed. Please try again.');
      setIsProcessing(false);
      setProcessingStep('');
      setProcessingProgress(0);
    }
  };

  const formatTime = (s: number) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  // ── Processing screen ─────────────────────────────────────────────────────
  if (isProcessing) {
    // Determine which phase we're in for the icon/label
    const isChunking = processingStep.toLowerCase().includes('split') ||
      processingStep.toLowerCase().includes('chunk') ||
      processingStep.toLowerCase().includes('prepar');
    const isTranscribing = processingStep.toLowerCase().includes('transcrib');
    const isAnalysing = processingStep.toLowerCase().includes('analys') ||
      processingStep.toLowerCase().includes('batch') ||
      processingStep.toLowerCase().includes('language');
    const isFeedback = processingStep.toLowerCase().includes('feedback') ||
      processingStep.toLowerCase().includes('personal');
    const isDone = processingStep.toLowerCase().includes('done') ||
      processingStep.toLowerCase().includes('final');

    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] animate-fade-in space-y-8 px-4">
        {/* Spinner */}
        <div className="relative">
          <div className="h-24 w-24 rounded-full border-4 border-indigo-100 animate-ping absolute top-0 left-0" />
          <div className="h-24 w-24 rounded-full bg-white flex items-center justify-center shadow-xl relative z-10">
            <Loader2 className="animate-spin text-indigo-600" size={40} />
          </div>
        </div>

        <h2 className="text-2xl font-bold text-slate-800 text-center">
          Analysing Your Performance…
        </h2>

        {/* Progress bar */}
        <div className="w-full max-w-md">
          <div className="flex justify-between text-xs text-slate-500 mb-1.5 font-medium">
            <span>{processingProgress}%</span>
            <span>
              {processingProgress < 20 ? 'Preparing' :
               processingProgress < 60 ? 'Transcribing' :
               processingProgress < 90 ? 'Analysing' : 'Finishing up'}
            </span>
          </div>
          <div className="bg-slate-200 rounded-full h-3 overflow-hidden shadow-inner">
            <div
              className="bg-gradient-to-r from-indigo-500 to-purple-600 h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${processingProgress}%` }}
            />
          </div>
        </div>

        {/* Step pipeline visual */}
        <div className="w-full max-w-lg">
          <div className="grid grid-cols-4 gap-2">
            {[
              { icon: '🎵', label: 'Chunking', active: isChunking, done: processingProgress >= 20 },
              { icon: '🎤', label: 'Transcribing', active: isTranscribing, done: processingProgress >= 65 },
              { icon: '🤖', label: 'Analysing', active: isAnalysing, done: processingProgress >= 91 },
              { icon: '✨', label: 'Feedback', active: isFeedback || isDone, done: processingProgress >= 100 },
            ].map((step) => (
              <div
                key={step.label}
                className={`flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition-all ${
                  step.done
                    ? 'border-emerald-300 bg-emerald-50'
                    : step.active
                    ? 'border-indigo-400 bg-indigo-50 scale-105 shadow-md'
                    : 'border-slate-200 bg-white opacity-40'
                }`}
              >
                <span className={`text-2xl ${step.active ? 'animate-bounce' : ''}`}>
                  {step.done ? '✅' : step.icon}
                </span>
                <span className={`text-xs font-semibold ${
                  step.done ? 'text-emerald-700' :
                  step.active ? 'text-indigo-700' : 'text-slate-400'
                }`}>
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Current step message */}
        <div className="text-center max-w-md">
          <p className="text-slate-600 font-medium text-sm">{processingStep}</p>
          <p className="text-slate-400 text-xs mt-1">
            {isTranscribing
              ? 'Large sessions are split into 5-minute chunks and processed in parallel'
              : isAnalysing
              ? 'Each chunk is analysed in batches — nothing is skipped'
              : isFeedback
              ? 'Almost there — generating your personalised coaching report'
              : isDone
              ? 'Wrapping up…'
              : 'This may take a few minutes for longer recordings'}
          </p>
        </div>
      </div>
    );
  }

  // ── Main UI ───────────────────────────────────────────────────────────────
  return (
    <div className="max-w-6xl mx-auto animate-fade-in flex flex-col min-h-screen pb-8 px-4 lg:px-0">
      {/* Top bar */}
      <div className="mb-4 lg:mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <button
          onClick={() => setView(AppView.DASHBOARD)}
          className="text-slate-500 hover:text-slate-800 flex items-center gap-2 font-medium transition-colors text-sm lg:text-base"
        >
          <ArrowLeft size={18} /> Back to Dashboard
        </button>
        <div className="flex items-center gap-3">
          <span className="text-xs lg:text-sm font-medium text-slate-600">Practice Language:</span>
          <div className="relative">
            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              disabled={isRecording || isStarting}
              className="appearance-none bg-white border border-slate-200 hover:border-indigo-300 rounded-xl pl-4 pr-10 py-2.5 text-sm font-bold text-indigo-700 shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer transition-all disabled:opacity-50"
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

      {/* Mode toggle */}
      <div className="mb-6 flex justify-center">
        <div className="inline-flex rounded-xl bg-white border-2 border-slate-200 p-1.5 shadow-sm">
          {(['record', 'upload'] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                if (m === 'record') { setUploadedVideo(null); setUploadedVideoUrl(null); }
                if (m === 'upload' && isRecording) stopRecording();
              }}
              disabled={isRecording || isProcessing}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-lg font-semibold text-sm transition-all ${
                mode === m
                  ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md'
                  : 'text-slate-600 hover:text-slate-800 disabled:opacity-50'
              }`}
            >
              {m === 'record' ? <><Camera size={18} /> Record Video</> : <><Upload size={18} /> Upload Video</>}
            </button>
          ))}
        </div>
      </div>

      {/* Card */}
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col relative mb-8">
        <div className="absolute top-0 left-0 w-full h-1 bg-slate-100 z-10">
          {isRecording && <div className="h-full bg-gradient-to-r from-rose-500 to-pink-500 animate-[progress_2s_ease-in-out_infinite]" />}
        </div>

        <div className="flex flex-col items-center justify-center space-y-6 p-8 bg-gradient-to-br from-slate-50 to-white min-h-[500px]">
          {/* Timer */}
          {mode === 'record' && (
            <div className="text-center">
              <div className={`text-7xl font-mono font-bold tracking-tight mb-3 transition-colors ${isRecording ? 'text-slate-900' : 'text-slate-300'}`}>
                {formatTime(duration)}
              </div>
              <p className="text-slate-500 uppercase tracking-widest text-xs font-bold mb-2">Session Duration</p>
              {isRecording && (
                <div className="flex items-center justify-center gap-2 mt-3">
                  <div className="w-3 h-3 bg-rose-500 rounded-full animate-pulse" />
                  <p className="text-indigo-600 text-sm font-semibold">Recording {selectedLanguage} Session</p>
                </div>
              )}
            </div>
          )}

          {/* Video preview */}
          <div className="w-full max-w-5xl aspect-video bg-slate-900 rounded-2xl lg:rounded-3xl overflow-hidden shadow-2xl relative mx-auto">
            {mode === 'record' ? (
              isRecording || isStarting ? (
                <>
                  <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
                  {isRecording && (
                    <div className="absolute top-3 right-3 bg-rose-500 text-white px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 shadow-lg">
                      <div className="w-2 h-2 bg-white rounded-full animate-pulse" /> REC
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center justify-center h-full gap-8 px-8">
                  <div className="h-32 w-32 rounded-full flex items-center justify-center bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-2xl animate-pulse">
                    <Camera size={52} />
                  </div>
                  <div className="text-center">
                    <p className="text-white font-bold text-2xl mb-3">Ready to Record {selectedLanguage}!</p>
                    <p className="text-slate-300 text-base max-w-md mx-auto">Click the button below to start</p>
                  </div>
                </div>
              )
            ) : uploadedVideoUrl ? (
              <video ref={videoRef} controls className="w-full h-full object-cover" />
            ) : (
              <div className="flex flex-col items-center justify-center h-full gap-8 px-8">
                <div className="h-32 w-32 rounded-full flex items-center justify-center bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-2xl animate-pulse">
                  <Upload size={52} />
                </div>
                <div className="text-center">
                  <p className="text-white font-bold text-2xl mb-3">Upload Your Video</p>
                  <p className="text-slate-300 text-base mb-4 max-w-md mx-auto">
                    Supports MP4, WebM, MOV — up to 2 GB, any length
                  </p>
                  <div className="bg-white/10 backdrop-blur-sm rounded-xl p-4 text-sm text-slate-300 max-w-sm mx-auto space-y-1.5">
                    <p className="flex items-center justify-center gap-2"><span className="text-green-400">✓</span> 30-minute sessions fully supported</p>
                    <p className="flex items-center justify-center gap-2"><span className="text-green-400">✓</span> Audio is split into chunks automatically</p>
                    <p className="flex items-center justify-center gap-2"><span className="text-green-400">✓</span> Complete transcript — nothing skipped</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Audio visualizer — only while recording */}
          {mode === 'record' && isRecording && (
            <div className="w-full max-w-5xl">
              <AudioVisualizer stream={liveStream} isRecording={isRecording} />
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="bg-gradient-to-br from-slate-50 via-white to-indigo-50 p-8 lg:p-12 flex flex-col items-center gap-4">
          {mode === 'record' ? (
            !isRecording ? (
              <button
                onClick={startRecording}
                disabled={isStarting}
                className="group relative w-full max-w-2xl disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="absolute -inset-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-2xl blur opacity-25 group-hover:opacity-75 group-hover:blur-xl transition-all duration-500" />
                <div className="relative flex items-center justify-center gap-4 px-10 py-6 rounded-2xl font-bold text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02] bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-600 hover:from-indigo-700 hover:via-purple-700 hover:to-indigo-700">
                  {isStarting ? (
                    <><Loader2 className="animate-spin w-7 h-7" /><span>Initialising Camera…</span></>
                  ) : (
                    <><div className="p-3 rounded-xl bg-white/20 backdrop-blur-sm"><Camera size={26} /></div><span>Start Recording Session</span><div className="ml-auto text-2xl">→</div></>
                  )}
                </div>
              </button>
            ) : (
              <button onClick={stopRecording} className="group relative w-full max-w-2xl">
                <div className="absolute -inset-1 bg-gradient-to-r from-rose-500 to-red-500 rounded-2xl blur opacity-25 group-hover:opacity-75 group-hover:blur-xl transition-all duration-500" />
                <div className="relative flex items-center justify-center gap-4 px-10 py-6 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 rounded-2xl font-bold text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02]">
                  <div className="p-3 bg-white/20 rounded-xl backdrop-blur-sm"><Square size={26} fill="currentColor" /></div>
                  <span>Stop Recording</span>
                  <div className="ml-auto flex items-center gap-2"><div className="w-2 h-2 bg-white rounded-full animate-pulse" /><span className="text-sm font-normal">REC</span></div>
                </div>
              </button>
            )
          ) : (
            <>
              <input ref={fileInputRef} type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
              {!uploadedVideo ? (
                <button onClick={() => fileInputRef.current?.click()} className="group relative w-full max-w-2xl">
                  <div className="absolute -inset-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-2xl blur opacity-25 group-hover:opacity-75 group-hover:blur-xl transition-all duration-500" />
                  <div className="relative flex items-center justify-center gap-4 px-10 py-6 rounded-2xl font-bold text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02] bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-600">
                    <div className="p-3 rounded-xl bg-white/20 backdrop-blur-sm"><Upload size={26} /></div>
                    <span>Choose Video File</span>
                    <div className="ml-auto text-2xl">→</div>
                  </div>
                </button>
              ) : (
                <div className="w-full max-w-2xl space-y-4">
                  <div className="bg-white rounded-xl p-4 border-2 border-indigo-100">
                    <p className="text-sm text-slate-600 mb-1">Selected File:</p>
                    <p className="font-semibold text-indigo-700">{uploadedVideo.name}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Size: {(uploadedVideo.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={processUploadedVideo}
                      className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold py-4 rounded-xl shadow-lg transition-all hover:scale-[1.02]"
                    >
                      ✓ Analyse Video
                    </button>
                    <button
                      onClick={() => { setUploadedVideo(null); setUploadedVideoUrl(null); }}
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