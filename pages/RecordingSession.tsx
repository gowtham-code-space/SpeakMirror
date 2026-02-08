import React, { useState, useRef } from 'react';
import { Video, Square, Loader2, ArrowLeft, Camera } from 'lucide-react';
import { analyzeAudioSession, blobToBase64 } from '../services/groqService';
import { getProfile, saveSession } from '../services/storageService';
import { AppView, SessionData } from '../types';

const generateId = () => Math.random().toString(36).substr(2, 9);

interface RecordingSessionProps {
  setView: (view: AppView) => void;
  onSessionComplete: (session: SessionData) => void;
}

const RecordingSession: React.FC<RecordingSessionProps> = ({ setView, onSessionComplete }) => {
  const profile = getProfile();
  
  // Default to user's first language, or English
  const defaultLang = profile.languages && profile.languages.length > 0 ? profile.languages[0] : 'English';
  
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [duration, setDuration] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState(defaultLang);
  const [videoMimeType, setVideoMimeType] = useState<string>('video/webm');
  const [recordingStartTime, setRecordingStartTime] = useState<Date | null>(null);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const stopReadyRef = useRef({ video: false, audio: false });
  const durationRef = useRef<number>(0); // Use ref to track duration instead of relying on state closure

  const startRecording = async () => {
    setIsStarting(true);
    try {
      // Request camera and microphone access with high quality settings
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user'
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
          sampleRate: 48000,
          sampleSize: 16
        }
      });

      streamRef.current = stream;
      
      // Show video preview
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      
      // Configure MediaRecorder for high-quality video
      const videoOptions: MediaRecorderOptions = {
        mimeType: 'video/webm;codecs=vp8,opus',
        videoBitsPerSecond: 2500000, // 2.5 Mbps
        audioBitsPerSecond: 128000 // 128 kbps
      };
      
      // Fallback for browsers that don't support the codec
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
        if (stopReadyRef.current.audio) {
          handleRecordingStop();
        }
      };
      
      // PARALLEL AUDIO RECORDING for instant AI processing (no extraction needed!)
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
        // Duration is already captured in durationRef
        if (stopReadyRef.current.video) {
          handleRecordingStop();
        }
      };
      
      audioRecorder.start();

      // Record start time in IST (Indian Standard Time)
      const startTime = new Date();
      setRecordingStartTime(startTime);
      
      // Reset duration for new recording
      setDuration(0);
      
      // Reset stop flags for new recording
      stopReadyRef.current = { video: false, audio: false };
      
      videoRecorder.start();
      setIsRecording(true);
      
      // Use ref to track actual duration for accurate saving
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
      // Stop timer first and capture the duration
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
    
    const recordingEndTime = new Date();
    
    // Stop all streams and cleanup
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    
    // Clear video preview
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    const videoBlob = new Blob(chunksRef.current, { type: videoMimeType });
    const videoUrl = URL.createObjectURL(videoBlob);
    
    // Use pre-recorded audio (no extraction needed - instant!)
    if (audioChunksRef.current.length === 0) {
      console.error("Audio chunks are empty!");
      alert("Audio recording failed. Please try again.");
      setIsProcessing(false);
      return;
    }
    
    const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
    console.log(`Audio blob size: ${audioBlob.size} bytes`);
    
    if (audioBlob.size === 0) {
      console.error("Audio blob is empty!");
      alert("Audio recording failed. Please try again.");
      setIsProcessing(false);
      return;
    }
    
    const audioBase64 = await blobToBase64(audioBlob);

    try {
      // Use durationRef which has the accurate timer value
      const actualDuration = durationRef.current;
      
      console.log(`Duration captured from timer: ${actualDuration}s`);
      console.log(`Recording timestamps - Start: ${recordingStartTime?.toISOString()}, End: ${recordingEndTime.toISOString()}`);
      
      const aiResults = await analyzeAudioSession(
        audioBase64,
        selectedLanguage,
        'audio/webm' // AI processes audio track
      );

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
        audioUrl: undefined, // Audio is embedded in video
        transcript: aiResults.transcript || [],
        metrics: {
          ...aiResults.metrics,
          actualDuration: formatDuration(actualDuration),
          wordsSpoken: aiResults.transcript?.reduce((acc, seg) => 
            acc + seg.original.split(' ').length, 0) || 0,
          pauseCount: aiResults.transcript?.length || 0
        } as any,
        feedback: aiResults.feedback || {
            summary: "Analysis failed",
            strengths: [],
            improvements: [],
            actionItems: [],
            closingNote: ""
        }
      };

      // Pass videoBlob to saveSession for persistent storage
      console.log('=== SESSION SAVE DEBUG ===');
      console.log('Session ID:', newSession.id);
      console.log('Duration (seconds):', newSession.duration);
      console.log('Start Time:', newSession.startTime);
      console.log('End Time:', newSession.endTime);
      console.log('Metrics.actualDuration:', newSession.metrics.actualDuration);
      console.log('Timer ref value:', durationRef.current);
      console.log('========================');
      await saveSession(newSession, videoBlob);
      onSessionComplete(newSession);

    } catch (error) {
      console.error("Processing failed", error);
      
      // More informative error handling
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      
      if (errorMsg.includes('timeout')) {
        alert("⏱️ Analysis took too long. Try a shorter recording (under 5 minutes).");
      } else if (errorMsg.includes('transcription')) {
        alert("🎤 Transcription failed. Ensure clear audio and try again.");
      } else if (errorMsg.includes('network')) {
        alert("🌐 Network error. Check your connection and try again.");
      } else {
        alert("⚠️ AI Analysis failed. Your recording was saved. Try again or contact support.");
      }
      
      setIsProcessing(false);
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
        <div className="text-slate-500 text-center max-w-md space-y-2">
            <p>📹 Processing video recording...</p>
            <p>🎤 Processing clean audio track...</p>
            <p>📝 Creating high-quality transcript...</p>
            <p>📊 Calculating confidence & clarity scores...</p>
            <p>⚡ Generating AI feedback...</p>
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
                 <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-indigo-600">
                    ▼
                </div>
             </div>
         </div>
      </div>

      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col relative mb-8">
         {/* Status Bar */}
         <div className="absolute top-0 left-0 w-full h-1 bg-slate-100 z-10">
             {isRecording && <div className="h-full bg-gradient-to-r from-rose-500 to-pink-500 animate-[progress_2s_ease-in-out_infinite]"></div>}
         </div>
         
         <div className="flex flex-col items-center justify-center space-y-8 p-8 bg-gradient-to-br from-slate-50 to-white min-h-[500px]">
            {/* Timer Display */}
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

            {/* Video Preview Area - Larger on mobile */}
            <div className="w-full max-w-5xl aspect-video bg-slate-900 rounded-2xl lg:rounded-3xl overflow-hidden shadow-2xl relative mx-auto">
                {isRecording || isStarting ? (
                     <>
                       <video 
                         ref={videoRef}
                         autoPlay
                         muted
                         playsInline
                         className="w-full h-full object-cover"
                       />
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
                        <p className="text-xs text-slate-500">Requesting camera & microphone access</p>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center h-full gap-6 lg:gap-8 px-4 lg:px-8">
                        <div className="h-20 w-20 lg:h-32 lg:w-32 rounded-full flex items-center justify-center transition-all duration-300 bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-2xl animate-pulse">
                             <Camera size={40} className="lg:w-16 lg:h-16" />
                        </div>
                        <div className="text-center">
                          <p className="text-white font-bold text-xl lg:text-2xl mb-2 lg:mb-3">Ready to Record {selectedLanguage}!</p>
                          <p className="text-slate-300 text-sm lg:text-base mb-4 lg:mb-6 max-w-md mx-auto">Click the big camera button below to start your session</p>
                          <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 lg:p-4 text-xs lg:text-sm text-slate-300 max-w-md mx-auto">
                            <p className="flex items-center justify-center gap-2 mb-2">
                              <span className="text-green-400">✓</span> Camera will turn on automatically
                            </p>
                            <p className="flex items-center justify-center gap-2">
                              <span className="text-green-400">✓</span> Speak naturally and we'll analyze your performance
                            </p>
                          </div>
                        </div>
                    </div>
                )}
            </div>
         </div>

         {/* Control Panel */}
         <div className="bg-gradient-to-br from-slate-50 via-white to-indigo-50 p-6 lg:p-12 flex flex-col items-center gap-4 lg:gap-6">
             {!isRecording ? (
                 <div className="flex flex-col items-center gap-4 lg:gap-6 w-full max-w-2xl">
                   <button 
                      onClick={startRecording}
                      disabled={isStarting}
                      className="group relative w-full disabled:opacity-50 disabled:cursor-not-allowed"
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
                   
                   <div className="text-center p-4 lg:p-6 rounded-lg lg:rounded-xl bg-gradient-to-br from-indigo-50 to-purple-50 border-2 border-indigo-100 w-full">
                     <p className="text-indigo-900 font-bold text-sm lg:text-base mb-2">✨ Ready to Practice {selectedLanguage}</p>
                     <p className="text-indigo-700 text-xs lg:text-sm">Your camera will activate and AI will analyze your speech in real-time</p>
                   </div>
                 </div>
             ) : (
                 <div className="flex flex-col items-center gap-4 lg:gap-6 w-full max-w-2xl">
                   <button onClick={stopRecording} className="group relative w-full">
                       <div className="absolute -inset-1 bg-gradient-to-r from-rose-500 via-red-500 to-rose-500 rounded-xl lg:rounded-2xl blur opacity-25 group-hover:opacity-75 transition-all duration-500 group-hover:blur-xl"></div>
                       <div className="relative flex items-center justify-center gap-3 lg:gap-4 px-6 lg:px-10 py-4 lg:py-6 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 rounded-xl lg:rounded-2xl font-bold text-base lg:text-lg text-white shadow-2xl transform transition-all group-hover:scale-[1.02]">
                          <div className="p-2 lg:p-3 bg-white/20 rounded-lg lg:rounded-xl backdrop-blur-sm">
                            <Square size={22} className="lg:w-7 lg:h-7" fill="currentColor" />
                          </div>
                          <span className="text-sm lg:text-base">Stop Recording</span>
                          <div className="ml-auto">
                            <div className="flex items-center gap-2">
                              <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                              <span className="text-xs lg:text-sm font-normal">REC</span>
                            </div>
                          </div>
                       </div>
                   </button>
                   
                   <div className="text-center p-4 lg:p-6 rounded-lg lg:rounded-xl bg-gradient-to-br from-rose-50 to-red-50 border-2 border-rose-100 w-full">
                     <p className="text-rose-900 font-bold text-sm lg:text-base mb-2">🎙️ Recording in Progress</p>
                     <p className="text-rose-700 text-xs lg:text-sm">Speak naturally - AI is analyzing your {selectedLanguage} pronunciation and fluency</p>
                   </div>
                 </div>
             )}
         </div>
      </div>
    </div>
  );
};

export default RecordingSession;