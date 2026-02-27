import React, { useState, useRef, useEffect } from 'react';
import { SessionData } from '../types';
import { ArrowLeft, CheckCircle2, Zap, Clock, AlertTriangle, Layers, Mic2, Info, Calendar, Download, Trash2, FileText, Image as ImageIcon } from 'lucide-react';
import { getMediaBlob, deleteSession } from '../services/storageService';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

interface SessionReportProps {
  session: SessionData;
  onBack: () => void;
}

const SessionReport: React.FC<SessionReportProps> = ({ session, onBack }) => {
  const [activeSegmentId, setActiveSegmentId] = useState<number | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const transcriptContainerRef = useRef<HTMLDivElement>(null);
  const segmentRefs = useRef<(HTMLDivElement | null)[]>([]);

  const parseTimestamp = (timestamp: string): number => {
    const parts = timestamp.split('-')[0].trim().match(/(\d+):(\d+)/);
    if (!parts) return 0;
    return parseInt(parts[1]) * 60 + parseInt(parts[2]);
  };

  // Auto-highlight transcript based on video playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || session.sessionType !== 'speaking') return;

    const handleTimeUpdate = () => {
      const currentTime = video.currentTime;
      const currentSegmentIndex = session.transcript?.findIndex((segment, idx) => {
        const segmentTime = parseTimestamp(segment.timestamp);
        const nextSegmentTime =
          idx < (session.transcript?.length || 0) - 1
            ? parseTimestamp(session.transcript![idx + 1].timestamp)
            : Infinity;
        return currentTime >= segmentTime && currentTime < nextSegmentTime;
      });
      if (currentSegmentIndex !== undefined && currentSegmentIndex >= 0) {
        setActiveSegmentId(currentSegmentIndex);
      }
    };

    video.addEventListener('timeupdate', handleTimeUpdate);
    return () => video.removeEventListener('timeupdate', handleTimeUpdate);
  }, [session.transcript, session.sessionType]);

  // ✅ Scroll ONLY inside the transcript container — page and video never move
  useEffect(() => {
    if (activeSegmentId === null) return;

    const container = transcriptContainerRef.current;
    const activeElement = segmentRefs.current[activeSegmentId];
    if (!container || !activeElement) return;

    const containerRect = container.getBoundingClientRect();
    const elementRect = activeElement.getBoundingClientRect();

    const elementTopRelative = elementRect.top - containerRect.top;
    const elementBottomRelative = elementRect.bottom - containerRect.top;
    const containerHeight = containerRect.height;

    const isAbove = elementTopRelative < 40;
    const isBelow = elementBottomRelative > containerHeight - 40;

    if (isAbove || isBelow) {
      const targetScrollTop =
        container.scrollTop +
        elementTopRelative -
        containerHeight / 2 +
        activeElement.offsetHeight / 2;

      container.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
    }
    // ✅ No scrollIntoView — that moves the whole page
  }, [activeSegmentId]);

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-600 bg-emerald-50 border-emerald-200';
    if (score >= 60) return 'text-amber-600 bg-amber-50 border-amber-200';
    return 'text-rose-600 bg-rose-50 border-rose-200';
  };

  const getSeverityColor = (severity: 'minor' | 'moderate' | 'major') => {
    switch (severity) {
      case 'minor': return 'decoration-amber-400 decoration-wavy decoration-2';
      case 'moderate': return 'decoration-orange-500 decoration-wavy decoration-2';
      case 'major': return 'decoration-rose-600 decoration-wavy decoration-2';
      default: return '';
    }
  };

  const getSeverityBadgeColor = (severity: 'minor' | 'moderate' | 'major') => {
    switch (severity) {
      case 'minor': return 'bg-amber-100 text-amber-800 border-amber-300';
      case 'moderate': return 'bg-orange-100 text-orange-800 border-orange-300';
      case 'major': return 'bg-rose-100 text-rose-800 border-rose-300';
      default: return 'bg-slate-100 text-slate-800';
    }
  };

  const getConfidenceLabel = (score: number) => {
    if (score >= 80) return 'Confident';
    if (score >= 60) return 'Neutral';
    return 'Hesitant';
  };

  const renderHighlightedText = () => {
    if (!session.writtenText || !session.writingErrors || session.writingErrors.length === 0) {
      return <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{session.writtenText}</p>;
    }

    const text = session.writtenText;
    const errorsToHighlight = [...session.writingErrors]
      .filter(error => error.severity !== 'minor')
      .sort((a, b) => a.startIndex - b.startIndex);

    const segments = [];
    let lastIndex = 0;

    errorsToHighlight.forEach((error, idx) => {
      const startIdx = Math.max(0, Math.min(error.startIndex, text.length));
      const endIdx = Math.max(startIdx, Math.min(error.endIndex, text.length));
      if (startIdx < lastIndex || startIdx >= endIdx) return;
      if (startIdx > lastIndex) {
        segments.push(<span key={`text-${idx}`}>{text.substring(lastIndex, startIdx)}</span>);
      }
      segments.push(
        <span
          key={`error-${idx}`}
          className={`underline cursor-pointer hover:bg-slate-100 ${getSeverityColor(error.severity)}`}
          title={error.explanation}
          onClick={() => {
            const originalIdx = session.writingErrors?.findIndex(e => e === error);
            if (originalIdx !== undefined && originalIdx >= 0) setActiveSegmentId(originalIdx);
          }}
        >
          {text.substring(startIdx, endIdx)}
        </span>
      );
      lastIndex = endIdx;
    });

    if (lastIndex < text.length) {
      segments.push(<span key="text-end">{text.substring(lastIndex)}</span>);
    }

    return (
      <div className="space-y-2">
        <p className="text-slate-800 leading-relaxed text-lg whitespace-pre-wrap">{segments}</p>
        <p className="text-xs text-slate-500 italic">
          Note: Only moderate and major errors are underlined. Minor errors (like capitalization) are shown in the error list below.
        </p>
      </div>
    );
  };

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
      hour12: true,
    });
  };

  const formatDuration = (seconds: number) => {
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

  const getActualDuration = () => {
    if (session.duration > 0) return session.duration;
    if (session.startTime && session.endTime) {
      const start = new Date(session.startTime).getTime();
      const end = new Date(session.endTime).getTime();
      const calculated = Math.floor((end - start) / 1000);
      if (calculated > 0 && calculated < 86400) return calculated;
    }
    return 0;
  };

  const displayDuration = getActualDuration();

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      if (session.sessionType === 'writing') {
        await generatePDFReport();
      } else {
        let blob = await getMediaBlob(session.id);
        if (!blob && session.videoUrl) {
          const response = await fetch(session.videoUrl);
          blob = await response.blob();
        }
        if (!blob) { alert('Video not available for download.'); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `speakmirror_session_${session.id}.webm`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      console.error('Download failed', error);
      alert('Download failed. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  const generatePDFReport = async () => {
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 15;
    const contentWidth = pageWidth - 2 * margin;
    let yPos = margin;

    const checkPageBreak = (neededSpace: number) => {
      if (yPos + neededSpace > pageHeight - margin) { pdf.addPage(); yPos = margin; return true; }
      return false;
    };

    pdf.setFillColor(99, 102, 241);
    pdf.rect(0, 0, pageWidth, 40, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(24); pdf.setFont('helvetica', 'bold');
    pdf.text(`${session.language} Writing Analysis`, pageWidth / 2, 20, { align: 'center' });
    pdf.setFontSize(12); pdf.setFont('helvetica', 'normal');
    pdf.text(formatDateIST(session.startTime || session.date), pageWidth / 2, 30, { align: 'center' });
    yPos = 50;

    pdf.setTextColor(0, 0, 0);
    pdf.setFontSize(16); pdf.setFont('helvetica', 'bold');
    pdf.text('Performance Metrics', margin, yPos); yPos += 8;
    pdf.setFillColor(249, 250, 251);
    pdf.rect(margin, yPos, contentWidth, 35, 'F');
    pdf.setFontSize(10); pdf.setFont('helvetica', 'bold');
    const col1 = margin + 10; const col2 = margin + contentWidth / 2;
    yPos += 8;
    pdf.text('Words:', col1, yPos); pdf.setFont('helvetica', 'normal'); pdf.text(`${session.metrics.wordsSpoken || 0}`, col1 + 30, yPos);
    pdf.setFont('helvetica', 'bold'); pdf.text('Grammar:', col2, yPos); pdf.setFont('helvetica', 'normal'); pdf.text(`${session.metrics.grammarScore || 0}%`, col2 + 30, yPos);
    yPos += 7;
    pdf.setFont('helvetica', 'bold'); pdf.text('Sentences:', col1, yPos); pdf.setFont('helvetica', 'normal'); pdf.text(`${session.metrics.sentenceCount || 0}`, col1 + 30, yPos);
    pdf.setFont('helvetica', 'bold'); pdf.text('Vocabulary:', col2, yPos); pdf.setFont('helvetica', 'normal'); pdf.text(`${session.metrics.vocabularyScore || 0}%`, col2 + 30, yPos);
    yPos += 7;
    pdf.setFont('helvetica', 'bold'); pdf.text('Duration:', col1, yPos); pdf.setFont('helvetica', 'normal'); pdf.text(formatDuration(getActualDuration()), col1 + 30, yPos);
    pdf.setFont('helvetica', 'bold'); pdf.text('Coherence:', col2, yPos); pdf.setFont('helvetica', 'normal'); pdf.text(`${session.metrics.coherenceScore || 0}%`, col2 + 30, yPos);
    yPos += 15;

    if (session.imageUrl) {
      checkPageBreak(80);
      pdf.setFontSize(14); pdf.setFont('helvetica', 'bold'); pdf.text('Uploaded Image', margin, yPos); yPos += 8;
      try {
        const img = new Image(); img.crossOrigin = 'anonymous';
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = session.imageUrl!; });
        const imgHeight = (img.height / img.width) * contentWidth;
        const finalHeight = Math.min(imgHeight, 100);
        const finalWidth = (finalHeight / imgHeight) * contentWidth;
        checkPageBreak(finalHeight + 10);
        pdf.addImage(img, 'JPEG', margin + (contentWidth - finalWidth) / 2, yPos, finalWidth, finalHeight);
        yPos += finalHeight + 10;
      } catch {
        pdf.setFontSize(10); pdf.setFont('helvetica', 'italic'); pdf.setTextColor(150, 150, 150);
        pdf.text('Image could not be loaded', margin, yPos); yPos += 10;
      }
    }

    checkPageBreak(40);
    pdf.setTextColor(0, 0, 0); pdf.setFontSize(14); pdf.setFont('helvetica', 'bold');
    pdf.text('Your Original Text', margin, yPos); yPos += 8;
    pdf.setFillColor(254, 249, 195);
    const origLines = pdf.splitTextToSize(session.writtenText || 'No text', contentWidth - 10);
    const origH = origLines.length * 6 + 10;
    checkPageBreak(origH);
    pdf.rect(margin, yPos, contentWidth, origH, 'F');
    pdf.setFontSize(10); pdf.setFont('helvetica', 'normal');
    pdf.text(origLines, margin + 5, yPos + 7); yPos += origH + 10;

    if (session.writingErrors && session.writingErrors.length > 0) {
      checkPageBreak(30);
      pdf.setFontSize(14); pdf.setFont('helvetica', 'bold');
      pdf.text(`Errors Found (${session.writingErrors.length})`, margin, yPos); yPos += 10;
      session.writingErrors.forEach(error => {
        const errorH = 35; checkPageBreak(errorH);
        const sc: [number, number, number] = error.severity === 'major' ? [239, 68, 68] : error.severity === 'moderate' ? [251, 146, 60] : [234, 179, 8];
        pdf.setDrawColor(...sc); pdf.setLineWidth(0.5); pdf.rect(margin, yPos, contentWidth, errorH);
        pdf.setFontSize(9); pdf.setFont('helvetica', 'bold'); pdf.setTextColor(...sc);
        pdf.text(`${error.severity.toUpperCase()} - ${error.category}`, margin + 3, yPos + 5);
        pdf.setTextColor(0, 0, 0); pdf.setFont('helvetica', 'normal'); yPos += 10;
        pdf.setTextColor(220, 38, 38);
        const eLines = pdf.splitTextToSize(`❌ ${error.errorText}`, contentWidth - 10);
        pdf.text(eLines, margin + 3, yPos); yPos += eLines.length * 5;
        pdf.setTextColor(34, 197, 94);
        const cLines = pdf.splitTextToSize(`✓ ${error.correction}`, contentWidth - 10);
        pdf.text(cLines, margin + 3, yPos); yPos += cLines.length * 5;
        pdf.setFontSize(8); pdf.setTextColor(100, 100, 100);
        const xLines = pdf.splitTextToSize(error.explanation, contentWidth - 10);
        pdf.text(xLines, margin + 3, yPos); yPos += errorH - 20 + 10;
      });
    }

    if (session.correctedText) {
      checkPageBreak(40);
      pdf.setTextColor(0, 0, 0); pdf.setFontSize(14); pdf.setFont('helvetica', 'bold');
      pdf.text('Corrected Version', margin, yPos); yPos += 8;
      pdf.setFillColor(220, 252, 231);
      const corrLines = pdf.splitTextToSize(session.correctedText, contentWidth - 10);
      const corrH = corrLines.length * 6 + 10;
      checkPageBreak(corrH);
      pdf.rect(margin, yPos, contentWidth, corrH, 'F');
      pdf.setFontSize(10); pdf.setFont('helvetica', 'normal');
      pdf.text(corrLines, margin + 5, yPos + 7); yPos += corrH + 10;
    }

    checkPageBreak(60);
    pdf.setFontSize(14); pdf.setFont('helvetica', 'bold'); pdf.text('AI Feedback', margin, yPos); yPos += 8;
    pdf.setFillColor(239, 246, 255); pdf.setFontSize(10); pdf.setFont('helvetica', 'italic');
    const sumLines = pdf.splitTextToSize(session.feedback.summary, contentWidth - 10);
    const sumH = sumLines.length * 6 + 8;
    checkPageBreak(sumH);
    pdf.rect(margin, yPos, contentWidth, sumH, 'F');
    pdf.text(sumLines, margin + 5, yPos + 6); yPos += sumH + 8;

    if (session.feedback.strengths.length > 0) {
      checkPageBreak(30); pdf.setFont('helvetica', 'bold'); pdf.text('Strengths:', margin, yPos); yPos += 6;
      pdf.setFont('helvetica', 'normal');
      session.feedback.strengths.forEach(s => {
        const lines = pdf.splitTextToSize(`✓ ${s}`, contentWidth - 10);
        checkPageBreak(lines.length * 5 + 2); pdf.text(lines, margin + 5, yPos); yPos += lines.length * 5 + 2;
      });
      yPos += 3;
    }

    if (session.feedback.improvements.length > 0) {
      checkPageBreak(30); pdf.setFont('helvetica', 'bold'); pdf.text('Areas to Improve:', margin, yPos); yPos += 6;
      pdf.setFont('helvetica', 'normal');
      session.feedback.improvements.forEach(s => {
        const lines = pdf.splitTextToSize(`! ${s}`, contentWidth - 10);
        checkPageBreak(lines.length * 5 + 2); pdf.text(lines, margin + 5, yPos); yPos += lines.length * 5 + 2;
      });
    }

    pdf.save(`writing_analysis_${session.language}_${new Date(session.date).toISOString().split('T')[0]}.pdf`);
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete this session? This action cannot be undone.')) return;
    setIsDeleting(true);
    try {
      await deleteSession(session.id);
      alert('Session deleted successfully!');
      onBack();
    } catch (error) {
      console.error('Delete failed', error);
      alert('Failed to delete session. Please try again.');
      setIsDeleting(false);
    }
  };

  return (
    <div className="animate-fade-in pb-12 max-w-7xl mx-auto">

      {/* ── Header ── */}
      <div className="mb-8">
        <button onClick={onBack} className="flex items-center gap-2 text-slate-600 hover:text-slate-900 mb-6 font-medium transition-colors">
          <ArrowLeft size={20} /> Back to Dashboard
        </button>

        <div className="bg-gradient-to-br from-indigo-600 to-purple-600 rounded-3xl p-8 text-white shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl" />
          <div className="relative z-10">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h1 className="text-4xl font-bold mb-3">{session.language} Session Analysis</h1>
                <div className="flex items-center gap-6 text-indigo-100">
                  <span className="flex items-center gap-2"><Calendar size={18} />{formatDateIST(session.startTime || session.date)}</span>
                  <span className="flex items-center gap-2"><Clock size={18} />{formatDuration(displayDuration)}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={handleDownload} disabled={isDownloading}
                  className="flex items-center gap-2 bg-white/15 hover:bg-white/25 text-white px-4 py-2.5 rounded-full text-sm font-semibold transition-all disabled:opacity-50 hover:scale-105 shadow-lg">
                  <Download size={16} />
                  {isDownloading ? 'Preparing...' : session.sessionType === 'writing' ? 'Download Report' : 'Download'}
                </button>
                <button onClick={handleDelete} disabled={isDeleting}
                  className="flex items-center gap-2 bg-rose-500/30 hover:bg-rose-500/50 text-white px-4 py-2.5 rounded-full text-sm font-semibold transition-all disabled:opacity-50 hover:scale-105 shadow-lg group/del">
                  {isDeleting
                    ? <><div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" /><span>Deleting...</span></>
                    : <><Trash2 size={16} className="group-hover/del:animate-pulse" /><span>Delete</span></>}
                </button>
              </div>
            </div>

            {session.sessionType === 'writing' && (
              <div className="space-y-6">
                {session.imageUrl && (
                  <div className="bg-white p-8 rounded-2xl shadow-xl border border-slate-200">
                    <h3 className="text-xl font-bold text-slate-900 mb-4 flex items-center gap-2">
                      <ImageIcon size={24} className="text-indigo-600" /> Uploaded Image
                    </h3>
                    <img src={session.imageUrl} alt="Uploaded note" className="w-full max-h-[500px] object-contain rounded-xl border border-slate-200" />
                  </div>
                )}
                <div className="bg-white p-8 rounded-2xl shadow-xl border border-slate-200">
                  <h3 className="text-xl font-bold text-slate-900 mb-4 flex items-center gap-2">
                    <FileText size={24} className="text-purple-600" /> Your Written Text
                  </h3>
                  <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{session.writtenText || 'No text available'}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Metrics ── */}
      {session.sessionType === 'writing' ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: 'Grammar', value: `${session.metrics.grammarScore || 0}%`, score: session.metrics.grammarScore || 0 },
            { label: 'Vocabulary', value: `${session.metrics.vocabularyScore || 0}%`, score: session.metrics.vocabularyScore || 0 },
            { label: 'Coherence', value: `${session.metrics.coherenceScore || 0}%`, score: session.metrics.coherenceScore || 0 },
          ].map(m => (
            <div key={m.label} className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(m.score)}`}>
              <div className="text-4xl font-bold mb-2">{m.value}</div>
              <div className="text-xs font-bold uppercase tracking-wider opacity-90">{m.label}</div>
            </div>
          ))}
          <div className="bg-white p-6 rounded-2xl border-2 border-blue-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-blue-600 mb-2">{session.metrics.wordsSpoken || 0}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Words</div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
          <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics?.confidenceScore || 0)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics?.confidenceScore || 0}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Confidence</div>
          </div>
          <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics?.clarityScore || 0)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics?.clarityScore || 0}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Clarity</div>
          </div>
          <div className="bg-white p-6 rounded-2xl border-2 border-blue-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-blue-600 mb-2">{session.metrics?.wordsSpoken || 0}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Words</div>
          </div>
          <div className="bg-white p-6 rounded-2xl border-2 border-slate-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-slate-900 mb-2">{session.metrics?.fillerWordCount || 0}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Fillers</div>
          </div>
          <div className="bg-white p-6 rounded-2xl border-2 border-purple-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-purple-600 mb-2">{session.metrics?.speechPace || 0}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">WPM</div>
          </div>
        </div>
      )}

      {/* ── Split Screen (Speaking) ── */}
      {session.sessionType === 'speaking' && (session.videoUrl || session.audioUrl) && (
        <div className="mb-8 bg-gradient-to-br from-slate-50 to-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
          {/*
            Key layout decisions:
            - height: 700px on the wrapper so both columns are the same fixed height
            - Left column: flex-col, overflow-hidden — the inner scroll div handles scrolling
            - Right column: overflow-hidden — video never moves
          */}
          <div className="grid lg:grid-cols-[45%,55%]" style={{ height: '700px' }}>

            {/* LEFT — transcript scrolls internally */}
            <div className="flex flex-col border-r border-slate-200 overflow-hidden">

              {/* Sticky header inside left column */}
              <div className="flex-shrink-0 bg-gradient-to-r from-indigo-500 to-purple-600 px-6 py-4 border-b border-indigo-400">
                <h2 className="font-bold text-white flex items-center gap-2 text-lg">
                  <Layers size={20} /> Transcript & AI Suggestions
                </h2>
                <div className="flex gap-2 mt-2 flex-wrap">
                  <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500 text-white font-semibold shadow-sm">80-100% Confident</span>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500 text-white font-semibold shadow-sm">60-79% Neutral</span>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-rose-500 text-white font-semibold shadow-sm">&lt;60% Hesitant</span>
                </div>
              </div>

              {/* This is the ONLY thing that scrolls */}
              <div
                ref={transcriptContainerRef}
                className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 bg-slate-50"
              >
                {session.transcript && session.transcript.length > 0 ? (
                  session.transcript.map((segment, idx) => (
                    <div
                      key={idx}
                      ref={el => { segmentRefs.current[idx] = el; }}
                      className={`p-4 transition-all duration-200 cursor-pointer ${
                        activeSegmentId === idx
                          ? 'bg-indigo-50 border-l-4 border-indigo-600 shadow-lg scale-[1.01]'
                          : 'bg-white hover:bg-slate-50 border-l-4 border-transparent'
                      }`}
                      onClick={() => {
                        setActiveSegmentId(idx);
                        if (videoRef.current) videoRef.current.currentTime = parseTimestamp(segment.timestamp);
                      }}
                    >
                      <div className="flex gap-3">
                        <div className="text-xs font-mono text-indigo-400 bg-indigo-50 px-2 py-1 rounded-md h-fit font-semibold flex-shrink-0">
                          {segment.timestamp}
                        </div>
                        <div className="flex-1 space-y-2.5 min-w-0">
                          <p className={`text-slate-800 text-sm leading-relaxed ${activeSegmentId === idx ? 'font-semibold' : 'font-medium'}`}>
                            {segment.original}
                          </p>
                          <div className="flex gap-2 bg-gradient-to-br from-indigo-50 to-purple-50 p-3 rounded-lg border border-indigo-100 shadow-sm">
                            <div className="shrink-0 text-indigo-600 mt-0.5"><CheckCircle2 size={14} /></div>
                            <div className="text-xs flex-1 min-w-0">
                              <p className="text-slate-900 font-semibold mb-1">{segment.corrected}</p>
                              {segment.tip && (
                                <p className="text-slate-600 flex items-start gap-1.5 mt-1.5">
                                  <Zap size={11} className="text-amber-500 mt-0.5 shrink-0" />
                                  <span className="leading-tight">{segment.tip}</span>
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 flex flex-col items-center gap-0.5 bg-slate-50 px-2.5 py-2 rounded-lg">
                          <div className={`text-lg font-bold ${
                            segment.confidence >= 80 ? 'text-emerald-600' :
                            segment.confidence >= 60 ? 'text-amber-600' : 'text-rose-600'
                          }`}>
                            {segment.confidence}
                          </div>
                          <span className="text-[9px] uppercase text-slate-400 font-bold tracking-wide">Score</span>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-slate-400 bg-white p-8">
                    <Mic2 size={48} className="mb-3 opacity-30" />
                    <p className="text-sm text-center">No speech detected. Try speaking louder or check your microphone.</p>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT — video is completely static, never scrolls */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center p-6 overflow-hidden">
              {session.videoUrl ? (
                <video
                  ref={videoRef}
                  controls
                  src={session.videoUrl}
                  className="w-full max-h-full object-contain rounded-lg shadow-2xl"
                  style={{ maxHeight: '640px' }}
                  controlsList="nodownload"
                >
                  Your browser does not support video playback.
                </video>
              ) : session.audioUrl ? (
                <div className="flex flex-col items-center justify-center w-full">
                  <div className="p-6 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-full mb-6 shadow-2xl">
                    <Mic2 size={48} className="text-white" />
                  </div>
                  <p className="text-white font-semibold text-xl mb-2">Audio Recording</p>
                  <p className="text-slate-400 text-sm mb-6">Legacy format</p>
                  <audio ref={videoRef as any} controls src={session.audioUrl} className="w-full max-w-md" />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* ── Speaking: Summary row ── */}
      {session.sessionType === 'speaking' && (
        <div className="mb-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow">
            <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2 text-sm">
              <Mic2 size={16} className="text-indigo-600" /> Summary
            </h3>
            <p className="text-slate-600 leading-relaxed text-xs">{session.feedback.summary}</p>
          </div>

          <div className="bg-gradient-to-br from-slate-50 to-slate-100 p-5 rounded-2xl border border-slate-200 shadow-sm">
            <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2 text-xs uppercase tracking-wide">
              <Info size={14} /> Scoring Guide
            </h3>
            <div className="space-y-1.5">
              {[['emerald', 'Confident', '80-100%'], ['amber', 'Neutral', '60-79%'], ['rose', 'Hesitant', '0-59%']].map(([c, l, r]) => (
                <div key={l} className="flex items-center justify-between text-xs">
                  <span className={`flex items-center gap-1.5 text-${c}-700 font-medium`}>
                    <span className={`w-2 h-2 rounded-full bg-${c}-500`} /> {l}
                  </span>
                  <span className="text-slate-500 font-semibold">{r}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-emerald-200 shadow-sm hover:shadow-md transition-shadow">
            <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2 text-sm">
              <CheckCircle2 size={16} className="text-emerald-600" /> Strengths
            </h3>
            <ul className="space-y-2">
              {session.feedback.strengths.slice(0, 3).map((s, i) => (
                <li key={i} className="flex gap-2 text-xs text-slate-700 leading-tight">
                  <span className="h-4 w-4 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0 text-[10px] mt-0.5">✓</span>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-rose-200 shadow-sm hover:shadow-md transition-shadow">
            <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2 text-sm">
              <AlertTriangle size={16} className="text-rose-600" /> Improvements
            </h3>
            <ul className="space-y-2">
              {session.feedback.improvements.slice(0, 3).map((s, i) => (
                <li key={i} className="flex gap-2 text-xs text-slate-700 leading-tight">
                  <span className="h-4 w-4 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 text-[10px] mt-0.5">!</span>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* ── Speaking: Coach note ── */}
      {session.sessionType === 'speaking' && (
        <div className="mb-8 bg-gradient-to-br from-slate-900 to-slate-800 text-slate-300 p-6 rounded-2xl shadow-xl relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-10"><Zap size={100} /></div>
          <div className="relative z-10">
            <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 mb-3">AI Coach's Detailed Feedback</h4>
            <p className="text-white text-sm leading-relaxed">"{session.feedback.closingNote}"</p>
          </div>
        </div>
      )}

      {/* ── Main content grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          {session.sessionType === 'writing' && (
            <>
              <div className="bg-white rounded-3xl shadow-lg border border-slate-100 overflow-hidden">
                <div className="bg-slate-50 px-6 py-4 border-b border-slate-200">
                  <h2 className="font-bold text-slate-800 flex items-center gap-2">
                    <FileText size={18} className="text-indigo-600" /> Your Writing (Errors Highlighted)
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">Click on underlined words to see details</p>
                </div>
                <div className="p-8">{renderHighlightedText()}</div>
                <div className="px-6 pb-4 flex gap-4 text-xs">
                  <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-amber-400 inline-block" /> Minor Error</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-orange-500 inline-block" /> Moderate Error</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-rose-600 inline-block" /> Major Error</span>
                </div>
              </div>

              {session.writingErrors && session.writingErrors.length > 0 && (
                <div className="bg-white rounded-3xl shadow-lg border border-slate-100 overflow-hidden">
                  <div className="bg-slate-50 px-6 py-4 border-b border-slate-200">
                    <h2 className="font-bold text-slate-800 flex items-center gap-2">
                      <AlertTriangle size={18} className="text-rose-600" /> Error Details ({session.writingErrors.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
                    {session.writingErrors.map((error, idx) => (
                      <div key={idx}
                        className={`p-6 transition-all cursor-pointer ${activeSegmentId === idx ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}
                        onClick={() => setActiveSegmentId(idx)}>
                        <div className="flex items-start gap-4">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold border ${getSeverityBadgeColor(error.severity)}`}>
                            {error.severity.toUpperCase()}
                          </span>
                          <div className="flex-1 space-y-2">
                            <div className="flex gap-2 items-start">
                              <span className="text-slate-400">❌</span>
                              <span className={`underline ${getSeverityColor(error.severity)} text-slate-800 font-medium`}>{error.errorText}</span>
                            </div>
                            <div className="flex gap-2 items-start">
                              <span className="text-emerald-500">✓</span>
                              <span className="text-emerald-700 font-semibold">{error.correction}</span>
                            </div>
                            <div className="bg-indigo-50 p-3 rounded-lg border border-indigo-100">
                              <p className="text-sm text-slate-700"><span className="font-semibold text-indigo-600">Explanation:</span> {error.explanation}</p>
                              <p className="text-xs text-slate-500 mt-1"><span className="font-semibold">Category:</span> {error.category}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {session.correctedText && (
                <div className="bg-gradient-to-br from-emerald-50 to-teal-50 rounded-3xl shadow-lg border border-emerald-200 overflow-hidden">
                  <div className="bg-emerald-100 px-6 py-4 border-b border-emerald-200">
                    <h2 className="font-bold text-emerald-900 flex items-center gap-2">
                      <CheckCircle2 size={18} className="text-emerald-600" /> Corrected Version
                    </h2>
                    <p className="text-xs text-emerald-700 mt-1">This is how your text should look</p>
                  </div>
                  <div className="p-8">
                    <p className="text-slate-800 leading-relaxed text-lg whitespace-pre-wrap">{session.correctedText}</p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="space-y-6">
          {session.sessionType === 'writing' && (
            <>
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-800 mb-3 flex items-center gap-2">
                  <Mic2 size={18} className="text-indigo-600" /> Discussion Summary
                </h3>
                <p className="text-slate-600 leading-relaxed text-sm">{session.feedback.summary}</p>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-600" /> Key Strengths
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

              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
                  <AlertTriangle size={18} className="text-rose-600" /> Areas to Improve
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

              <div className="bg-slate-900 text-slate-300 p-6 rounded-3xl shadow-lg relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-10"><Zap size={100} /></div>
                <div className="relative z-10">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 mb-2">Detailed Feedback</h4>
                  <p className="text-white italic font-medium leading-relaxed">"{session.feedback.closingNote}"</p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default SessionReport;