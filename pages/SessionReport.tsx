import React, { useState } from 'react';
import { SessionData } from '../types';
import { ArrowLeft, CheckCircle2, Zap, Clock, AlertTriangle, Layers, Mic2, Info, Calendar, Download, Trash2 } from 'lucide-react';
import { getMediaBlob, deleteSession } from '../services/storageService';

interface SessionReportProps {
  session: SessionData;
  onBack: () => void;
}

const SessionReport: React.FC<SessionReportProps> = ({ session, onBack }) => {
  const [activeSegmentId, setActiveSegmentId] = useState<number | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-600 bg-emerald-50 border-emerald-200';
    if (score >= 60) return 'text-amber-600 bg-amber-50 border-amber-200';
    return 'text-rose-600 bg-rose-50 border-rose-200';
  };

  const getConfidenceLabel = (score: number) => {
    if (score >= 80) return 'Confident';
    if (score >= 60) return 'Neutral';
    return 'Hesitant';
  };

  // Format date in IST
  const formatDateIST = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  };

  const formatDuration = (seconds: number) => {
    // Ensure non-negative duration
    const safeSecs = Math.max(0, Math.floor(seconds));
    const hrs = Math.floor(safeSecs / 3600);
    const mins = Math.floor((safeSecs % 3600) / 60);
    const secs = safeSecs % 60;
    
    const parts = [];
    if (hrs > 0) parts.push(`${hrs} hr`);
    if (mins > 0) parts.push(`${mins} min`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs} sec`);
    return parts.join(' ');
  };

  // Calculate actual duration from timestamps if session.duration is 0 or invalid
  const getActualDuration = () => {
    if (session.duration > 0) return session.duration;
    
    // Try to calculate from timestamps
    if (session.startTime && session.endTime) {
      const start = new Date(session.startTime).getTime();
      const end = new Date(session.endTime).getTime();
      const calculated = Math.floor((end - start) / 1000);
      if (calculated > 0 && calculated < 86400) {
        return calculated;
      }
    }
    
    return 0;
  };

  const displayDuration = getActualDuration();

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      let blob = await getMediaBlob(session.id);

      if (!blob && session.videoUrl) {
        const response = await fetch(session.videoUrl);
        blob = await response.blob();
      }

      if (!blob) {
        alert('Video not available for download.');
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `speakmirror_session_${session.id}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Download failed', error);
      alert('Download failed. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete this session? This action cannot be undone.')) {
      return;
    }
    
    setIsDeleting(true);
    try {
      await deleteSession(session.id);
      alert('Session deleted successfully!');
      onBack(); // Go back to dashboard after deletion
    } catch (error) {
      console.error('Delete failed', error);
      alert('Failed to delete session. Please try again.');
      setIsDeleting(false);
    }
  };

  return (
    <div className="animate-fade-in pb-12 max-w-7xl mx-auto">
      {/* Enhanced Header with Video Player */}
      <div className="mb-8">
        <button onClick={onBack} className="flex items-center gap-2 text-slate-600 hover:text-slate-900 mb-6 font-medium transition-colors">
          <ArrowLeft size={20} />
          Back to Dashboard
        </button>
        
        <div className="bg-gradient-to-br from-indigo-600 to-purple-600 rounded-3xl p-8 text-white shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl"></div>
          
          <div className="relative z-10">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h1 className="text-4xl font-bold mb-3">{session.language} Session Analysis</h1>
                <div className="flex items-center gap-6 text-indigo-100">
                  <span className="flex items-center gap-2">
                    <Calendar size={18} />
                    {formatDateIST(session.startTime || session.date)}
                  </span>
                  <span className="flex items-center gap-2">
                    <Clock size={18} />
                    {formatDuration(displayDuration)}
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="flex items-center gap-2 bg-white/15 hover:bg-white/25 text-white px-4 py-2.5 rounded-full text-sm font-semibold transition-all disabled:opacity-50 hover:scale-105 shadow-lg"
                  title="Download session video"
                >
                  <Download size={16} />
                  {isDownloading ? 'Preparing...' : 'Download'}
                </button>
                <button
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="flex items-center gap-2 bg-rose-500/30 hover:bg-rose-500/50 text-white px-4 py-2.5 rounded-full text-sm font-semibold transition-all disabled:opacity-50 hover:scale-105 shadow-lg group/del"
                  title="Delete session permanently"
                >
                  {isDeleting ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent"></div>
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} className="group-hover/del:animate-pulse" />
                      <span>Delete</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            
            {/* Video Player */}
            {(session.videoUrl || session.audioUrl) && (
              <div className="bg-black rounded-2xl overflow-hidden shadow-2xl">
                {session.videoUrl ? (
                  <video 
                    controls 
                    src={session.videoUrl} 
                    className="w-full aspect-video"
                    controlsList="nodownload"
                  >
                    Your browser does not support video playback.
                  </video>
                ) : session.audioUrl && (
                  <div className="flex items-center justify-center p-12 bg-slate-900">
                    <div className="w-full max-w-2xl">
                      <div className="flex items-center gap-4 mb-4">
                        <div className="p-4 bg-indigo-500 rounded-full">
                          <Mic2 size={32} className="text-white" />
                        </div>
                        <div>
                          <p className="text-white font-semibold text-lg">Audio Recording</p>
                          <p className="text-slate-400 text-sm">Legacy format</p>
                        </div>
                      </div>
                      <audio controls src={session.audioUrl} className="w-full" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Enhanced Metrics Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
         <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics.confidenceScore)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics.confidenceScore}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Confidence</div>
         </div>
         <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics.clarityScore)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics.clarityScore}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Clarity</div>
         </div>
         <div className="bg-white p-6 rounded-2xl border-2 border-blue-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-blue-600 mb-2">{session.metrics.wordsSpoken || 0}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Words</div>
         </div>
         <div className="bg-white p-6 rounded-2xl border-2 border-slate-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-slate-900 mb-2">{session.metrics.fillerWordCount}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Fillers</div>
         </div>
         <div className="bg-white p-6 rounded-2xl border-2 border-purple-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-purple-600 mb-2">{session.metrics.speechPace}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">WPM</div>
         </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left Column: Transcript */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-3xl shadow-lg border border-slate-100 overflow-hidden">
             <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex justify-between items-center">
                <h2 className="font-bold text-slate-800 flex items-center gap-2">
                   <Layers size={18} className="text-indigo-600" /> Transcript & AI Analysis
                </h2>
                <div className="flex gap-2">
                    <span className="text-xs px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-medium">80-100% High</span>
                    <span className="text-xs px-2 py-1 rounded bg-amber-100 text-amber-800 font-medium">60-79% Med</span>
                    <span className="text-xs px-2 py-1 rounded bg-rose-100 text-rose-800 font-medium">&lt;60% Low</span>
                </div>
             </div>
             
             <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto custom-scrollbar">
                {session.transcript.length > 0 ? session.transcript.map((segment, idx) => (
                   <div 
                     key={idx} 
                     className={`p-6 transition-all cursor-pointer ${activeSegmentId === idx ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}
                     onClick={() => setActiveSegmentId(idx)}
                   >
                      <div className="flex gap-4">
                         <div className="text-xs font-mono text-slate-400 pt-1 w-12 shrink-0">{segment.timestamp}</div>
                         <div className="flex-1 space-y-3">
                            <p className="text-slate-700 text-lg leading-relaxed font-medium">{segment.original}</p>

                            <div className="flex gap-3 bg-white p-4 rounded-xl border border-indigo-100 shadow-sm relative overflow-hidden">
                               <div className="absolute left-0 top-0 bottom-0 w-1 bg-indigo-500"></div>
                               <div className="mt-1 shrink-0 text-indigo-600">
                                  <CheckCircle2 size={18} />
                               </div>
                               <div>
                                  <p className="text-slate-900 font-semibold">{segment.corrected}</p>
                                  {segment.tip && (
                                     <p className="text-sm text-slate-500 mt-1 flex items-center gap-1">
                                       <Zap size={14} className="text-amber-500" /> {segment.tip}
                                     </p>
                                  )}
                               </div>
                            </div>
                         </div>
                         
                         <div className="shrink-0 flex flex-col items-center gap-1">
                            <div className={`text-sm font-bold ${
                                segment.confidence >= 80 ? 'text-emerald-600' :
                                segment.confidence >= 60 ? 'text-amber-600' :
                                'text-rose-600'
                            }`}>
                                {segment.confidence}%
                            </div>
                            <span className="text-[10px] uppercase text-slate-400 font-semibold">Confidence</span>
                         </div>
                      </div>
                   </div>
                )) : (
                    <div className="p-12 text-center text-slate-400">
                        No speech detected. Try speaking louder or check your microphone.
                    </div>
                )}
             </div>
          </div>
        </div>

        {/* Right Column: AI Summary & Analysis */}
        <div className="space-y-6">
           {/* Discussion Summary */}
           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
              <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2">
                  <Mic2 size={18} className="text-indigo-600"/> Discussion Summary
              </h3>
              <p className="text-slate-600 leading-relaxed text-sm">
                  {session.feedback.summary}
              </p>
           </div>
           
           {/* Confidence Legend Card (New Request) */}
           <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 shadow-inner">
               <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2 text-sm uppercase tracking-wide">
                   <Info size={16} /> Confidence Categories
               </h3>
               <div className="space-y-2">
                   <div className="flex items-center justify-between text-sm">
                       <span className="flex items-center gap-2 text-emerald-700 font-medium"><span className="w-2 h-2 rounded-full bg-emerald-500"></span> Confident</span>
                       <span className="text-slate-500">80 - 100%</span>
                   </div>
                   <div className="flex items-center justify-between text-sm">
                       <span className="flex items-center gap-2 text-amber-700 font-medium"><span className="w-2 h-2 rounded-full bg-amber-500"></span> Neutral</span>
                       <span className="text-slate-500">60 - 79%</span>
                   </div>
                   <div className="flex items-center justify-between text-sm">
                       <span className="flex items-center gap-2 text-rose-700 font-medium"><span className="w-2 h-2 rounded-full bg-rose-500"></span> Hesitant</span>
                       <span className="text-slate-500">0 - 59%</span>
                   </div>
               </div>
               <p className="text-xs text-slate-400 mt-3 leading-tight">
                   Scores are calculated dynamically based on tone, hesitation, and fluidity of speech.
               </p>
           </div>

           {/* Strengths */}
           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-emerald-600"/> Key Strengths
                </h3>
                <ul className="space-y-3">
                    {session.feedback.strengths.map((s, i) => (
                        <li key={i} className="flex gap-3 text-sm text-slate-700">
                            <span className="h-5 w-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0 text-xs">✓</span>
                            {s}
                        </li>
                    ))}
                </ul>
           </div>

           {/* Weaknesses / Improvements */}
           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <AlertTriangle size={18} className="text-rose-600"/> Areas to Improve
                </h3>
                <ul className="space-y-3">
                    {session.feedback.improvements.map((s, i) => (
                        <li key={i} className="flex gap-3 text-sm text-slate-700">
                            <span className="h-5 w-5 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 text-xs">!</span>
                            {s}
                        </li>
                    ))}
                </ul>
           </div>

           {/* Coach Note / Detailed Feedback */}
           <div className="bg-slate-900 text-slate-300 p-6 rounded-3xl shadow-lg relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-10">
                    <Zap size={100} />
                </div>
                <div className="relative z-10">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 mb-2">Detailed Feedback</h4>
                    <p className="text-white italic font-medium leading-relaxed">
                        "{session.feedback.closingNote}"
                    </p>
                </div>
           </div>
        </div>
      </div>
    </div>
  );
};

export default SessionReport;