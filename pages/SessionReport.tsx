import React, { useState } from 'react';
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

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-emerald-600 bg-emerald-50 border-emerald-200';
    if (score >= 60) return 'text-amber-600 bg-amber-50 border-amber-200';
    return 'text-rose-600 bg-rose-50 border-rose-200';
  };

  const getSeverityColor = (severity: 'minor' | 'moderate' | 'major') => {
    switch (severity) {
      case 'minor':
        return 'decoration-amber-400 decoration-wavy decoration-2';
      case 'moderate':
        return 'decoration-orange-500 decoration-wavy decoration-2';
      case 'major':
        return 'decoration-rose-600 decoration-wavy decoration-2';
      default:
        return '';
    }
  };

  const getSeverityBadgeColor = (severity: 'minor' | 'moderate' | 'major') => {
    switch (severity) {
      case 'minor':
        return 'bg-amber-100 text-amber-800 border-amber-300';
      case 'moderate':
        return 'bg-orange-100 text-orange-800 border-orange-300';
      case 'major':
        return 'bg-rose-100 text-rose-800 border-rose-300';
      default:
        return 'bg-slate-100 text-slate-800';
    }
  };

  const getConfidenceLabel = (score: number) => {
    if (score >= 80) return 'Confident';
    if (score >= 60) return 'Neutral';
    return 'Hesitant';
  };

  // Helper to render text with error highlighting
  const renderHighlightedText = () => {
    if (!session.writtenText || !session.writingErrors || session.writingErrors.length === 0) {
      return <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{session.writtenText}</p>;
    }

    const text = session.writtenText;
    // Only show underlines for moderate and major errors, not minor
    const errorsToHighlight = [...session.writingErrors]
      .filter(error => error.severity !== 'minor')
      .sort((a, b) => a.startIndex - b.startIndex);
    
    const segments = [];
    let lastIndex = 0;

    errorsToHighlight.forEach((error, idx) => {
      // Validate indices to prevent text corruption
      const startIdx = Math.max(0, Math.min(error.startIndex, text.length));
      const endIdx = Math.max(startIdx, Math.min(error.endIndex, text.length));
      
      // Skip if indices are invalid or overlapping with previous error
      if (startIdx < lastIndex || startIdx >= endIdx) {
        return;
      }

      // Add text before error (preserve whitespace)
      if (startIdx > lastIndex) {
        segments.push(
          <span key={`text-${idx}`}>{text.substring(lastIndex, startIdx)}</span>
        );
      }

      // Add error with underline (only moderate and major)
      segments.push(
        <span
          key={`error-${idx}`}
          className={`underline cursor-pointer hover:bg-slate-100 ${getSeverityColor(error.severity)}`}
          title={error.explanation}
          onClick={() => {
            // Find the original index in all errors for clicking
            const originalIdx = session.writingErrors?.findIndex(e => e === error);
            if (originalIdx !== undefined && originalIdx >= 0) {
              setActiveSegmentId(originalIdx);
            }
          }}
        >
          {text.substring(startIdx, endIdx)}
        </span>
      );

      lastIndex = endIdx;
    });

    // Add remaining text
    if (lastIndex < text.length) {
      segments.push(
        <span key="text-end">{text.substring(lastIndex)}</span>
      );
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
      if (session.sessionType === 'writing') {
        // Download writing analysis as PDF
        await generatePDFReport();
      } else {
        // Download video for speaking sessions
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
    const contentWidth = pageWidth - (2 * margin);
    let yPos = margin;

    // Helper to add new page if needed
    const checkPageBreak = (neededSpace: number) => {
      if (yPos + neededSpace > pageHeight - margin) {
        pdf.addPage();
        yPos = margin;
        return true;
      }
      return false;
    };

    // Title
    pdf.setFillColor(99, 102, 241); // Indigo
    pdf.rect(0, 0, pageWidth, 40, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(24);
    pdf.setFont('helvetica', 'bold');
    pdf.text(`${session.language} Writing Analysis`, pageWidth / 2, 20, { align: 'center' });
    pdf.setFontSize(12);
    pdf.setFont('helvetica', 'normal');
    pdf.text(formatDateIST(session.startTime || session.date), pageWidth / 2, 30, { align: 'center' });
    
    yPos = 50;

    // Metrics Section
    pdf.setTextColor(0, 0, 0);
    pdf.setFontSize(16);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Performance Metrics', margin, yPos);
    yPos += 8;

    pdf.setFillColor(249, 250, 251);
    pdf.rect(margin, yPos, contentWidth, 35, 'F');
    
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'bold');
    const col1 = margin + 10;
    const col2 = margin + contentWidth / 2;
    
    yPos += 8;
    pdf.text('Words:', col1, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${session.metrics.wordsSpoken || 0}`, col1 + 30, yPos);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Grammar:', col2, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${session.metrics.grammarScore || 0}%`, col2 + 30, yPos);
    
    yPos += 7;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Sentences:', col1, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${session.metrics.sentenceCount || 0}`, col1 + 30, yPos);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Vocabulary:', col2, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${session.metrics.vocabularyScore || 0}%`, col2 + 30, yPos);
    
    yPos += 7;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Duration:', col1, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(formatDuration(getActualDuration()), col1 + 30, yPos);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Coherence:', col2, yPos);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${session.metrics.coherenceScore || 0}%`, col2 + 30, yPos);
    
    yPos += 15;

    // Add uploaded image if exists
    if (session.imageUrl) {
      checkPageBreak(80);
      pdf.setFontSize(14);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Uploaded Image', margin, yPos);
      yPos += 8;

      try {
        // Load and add image
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = session.imageUrl!;
        });

        const imgWidth = contentWidth;
        const imgHeight = (img.height / img.width) * imgWidth;
        const maxHeight = 100;
        const finalHeight = Math.min(imgHeight, maxHeight);
        const finalWidth = (finalHeight / imgHeight) * imgWidth;

        checkPageBreak(finalHeight + 10);
        pdf.addImage(img, 'JPEG', margin + (contentWidth - finalWidth) / 2, yPos, finalWidth, finalHeight);
        yPos += finalHeight + 10;
      } catch (error) {
        console.error('Failed to add image to PDF:', error);
        pdf.setFontSize(10);
        pdf.setFont('helvetica', 'italic');
        pdf.setTextColor(150, 150, 150);
        pdf.text('Image could not be loaded', margin, yPos);
        yPos += 10;
      }
    }

    // Original Text
    checkPageBreak(40);
    pdf.setTextColor(0, 0, 0);
    pdf.setFontSize(14);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Your Original Text', margin, yPos);
    yPos += 8;

    pdf.setFillColor(254, 249, 195); // Light yellow
    const originalTextLines = pdf.splitTextToSize(session.writtenText || 'No text', contentWidth - 10);
    const textBlockHeight = originalTextLines.length * 6 + 10;
    
    if (checkPageBreak(textBlockHeight)) {
      // Recalculate after page break
    }
    
    pdf.rect(margin, yPos, contentWidth, textBlockHeight, 'F');
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'normal');
    pdf.text(originalTextLines, margin + 5, yPos + 7);
    yPos += textBlockHeight + 10;

    // Errors
    if (session.writingErrors && session.writingErrors.length > 0) {
      checkPageBreak(30);
      pdf.setFontSize(14);
      pdf.setFont('helvetica', 'bold');
      pdf.text(`Errors Found (${session.writingErrors.length})`, margin, yPos);
      yPos += 10;

      session.writingErrors.forEach((error, idx) => {
        const errorHeight = 35;
        checkPageBreak(errorHeight);

        // Error box
        const severityColor: [number, number, number] = error.severity === 'major' ? [239, 68, 68] :
                              error.severity === 'moderate' ? [251, 146, 60] : [234, 179, 8];
        pdf.setDrawColor(...severityColor);
        pdf.setLineWidth(0.5);
        pdf.rect(margin, yPos, contentWidth, errorHeight);

        // Error header
        pdf.setFontSize(9);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(...severityColor);
        pdf.text(`${error.severity.toUpperCase()} - ${error.category}`, margin + 3, yPos + 5);

        pdf.setTextColor(0, 0, 0);
        pdf.setFont('helvetica', 'normal');
        
        // Error text
        yPos += 10;
        pdf.setTextColor(220, 38, 38);
        const errorLines = pdf.splitTextToSize(`❌ ${error.errorText}`, contentWidth - 10);
        pdf.text(errorLines, margin + 3, yPos);
        yPos += errorLines.length * 5;

        // Correction
        pdf.setTextColor(34, 197, 94);
        const correctionLines = pdf.splitTextToSize(`✓ ${error.correction}`, contentWidth - 10);
        pdf.text(correctionLines, margin + 3, yPos);
        yPos += correctionLines.length * 5;

        // Explanation
        pdf.setFontSize(8);
        pdf.setTextColor(100, 100, 100);
        const explLines = pdf.splitTextToSize(error.explanation, contentWidth - 10);
        pdf.text(explLines, margin + 3, yPos);
        
        yPos += errorHeight - 20 + 10;
      });
    }

    // Corrected Text
    if (session.correctedText) {
      checkPageBreak(40);
      pdf.setTextColor(0, 0, 0);
      pdf.setFontSize(14);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Corrected Version', margin, yPos);
      yPos += 8;

      pdf.setFillColor(220, 252, 231); // Light green
      const correctedLines = pdf.splitTextToSize(session.correctedText, contentWidth - 10);
      const correctedHeight = correctedLines.length * 6 + 10;
      
      checkPageBreak(correctedHeight);
      pdf.rect(margin, yPos, contentWidth, correctedHeight, 'F');
      pdf.setFontSize(10);
      pdf.setFont('helvetica', 'normal');
      pdf.text(correctedLines, margin + 5, yPos + 7);
      yPos += correctedHeight + 10;
    }

    // Feedback
    checkPageBreak(60);
    pdf.setFontSize(14);
    pdf.setFont('helvetica', 'bold');
    pdf.text('AI Feedback', margin, yPos);
    yPos += 8;

    pdf.setFillColor(239, 246, 255); // Light blue
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'italic');
    const summaryLines = pdf.splitTextToSize(session.feedback.summary, contentWidth - 10);
    const summaryHeight = summaryLines.length * 6 + 8;
    checkPageBreak(summaryHeight);
    pdf.rect(margin, yPos, contentWidth, summaryHeight, 'F');
    pdf.text(summaryLines, margin + 5, yPos + 6);
    yPos += summaryHeight + 8;

    // Strengths
    if (session.feedback.strengths.length > 0) {
      checkPageBreak(30);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Strengths:', margin, yPos);
      yPos += 6;
      pdf.setFont('helvetica', 'normal');
      session.feedback.strengths.forEach(s => {
        const lines = pdf.splitTextToSize(`✓ ${s}`, contentWidth - 10);
        checkPageBreak(lines.length * 5 + 2);
        pdf.text(lines, margin + 5, yPos);
        yPos += lines.length * 5 + 2;
      });
      yPos += 3;
    }

    // Improvements
    if (session.feedback.improvements.length > 0) {
      checkPageBreak(30);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Areas to Improve:', margin, yPos);
      yPos += 6;
      pdf.setFont('helvetica', 'normal');
      session.feedback.improvements.forEach(s => {
        const lines = pdf.splitTextToSize(`! ${s}`, contentWidth - 10);
        checkPageBreak(lines.length * 5 + 2);
        pdf.text(lines, margin + 5, yPos);
        yPos += lines.length * 5 + 2;
      });
    }

    // Save PDF
    const fileName = `writing_analysis_${session.language}_${new Date(session.date).toISOString().split('T')[0]}.pdf`;
    pdf.save(fileName);
  };

  const generateWritingReport = (): string => {
    const lines = [];
    lines.push('='.repeat(80));
    lines.push(`WRITING ANALYSIS REPORT - ${session.language}`);
    lines.push('='.repeat(80));
    lines.push(`Date: ${formatDateIST(session.startTime || session.date)}`);
    lines.push(`Duration: ${formatDuration(getActualDuration())}`);
    lines.push('');
    
    // Metrics
    lines.push('METRICS');
    lines.push('-'.repeat(80));
    lines.push(`Words: ${session.metrics.wordsSpoken || 0}`);
    lines.push(`Sentences: ${session.metrics.sentenceCount || 0}`);
    lines.push(`Grammar Score: ${session.metrics.grammarScore || 0}%`);
    lines.push(`Vocabulary Score: ${session.metrics.vocabularyScore || 0}%`);
    lines.push(`Coherence Score: ${session.metrics.coherenceScore || 0}%`);
    lines.push('');
    
    // Original Text
    lines.push('YOUR ORIGINAL TEXT');
    lines.push('-'.repeat(80));
    lines.push(session.writtenText || '');
    lines.push('');
    
    // Errors
    if (session.writingErrors && session.writingErrors.length > 0) {
      lines.push(`ERRORS FOUND (${session.writingErrors.length})`);
      lines.push('-'.repeat(80));
      session.writingErrors.forEach((error, idx) => {
        lines.push(`\n${idx + 1}. [${error.severity.toUpperCase()}] ${error.category}`);
        lines.push(`   Error: "${error.errorText}"`);
        lines.push(`   Correction: "${error.correction}"`);
        lines.push(`   Explanation: ${error.explanation}`);
      });
      lines.push('');
    }
    
    // Corrected Text
    if (session.correctedText) {
      lines.push('CORRECTED VERSION');
      lines.push('-'.repeat(80));
      lines.push(session.correctedText);
      lines.push('');
    }
    
    // Feedback
    lines.push('AI FEEDBACK');
    lines.push('-'.repeat(80));
    lines.push(`Summary: ${session.feedback.summary}`);
    lines.push('');
    
    if (session.feedback.strengths.length > 0) {
      lines.push('Strengths:');
      session.feedback.strengths.forEach(s => lines.push(`  ✓ ${s}`));
      lines.push('');
    }
    
    if (session.feedback.improvements.length > 0) {
      lines.push('Areas to Improve:');
      session.feedback.improvements.forEach(s => lines.push(`  ! ${s}`));
      lines.push('');
    }
    
    if (session.feedback.actionItems.length > 0) {
      lines.push('Action Items:');
      session.feedback.actionItems.forEach(s => lines.push(`  → ${s}`));
      lines.push('');
    }
    
    lines.push('Detailed Feedback:');
    lines.push(session.feedback.closingNote);
    lines.push('');
    lines.push('='.repeat(80));
    lines.push('Generated by SpeakMirror - AI Language Coach');
    lines.push('='.repeat(80));
    
    return lines.join('\n');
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
                  title={session.sessionType === 'writing' ? 'Download analysis report' : 'Download session video'}
                >
                  <Download size={16} />
                  {isDownloading ? 'Preparing...' : (session.sessionType === 'writing' ? 'Download Report' : 'Download')}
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
            
            {/* Video Player / Written Text */}
            {session.sessionType === 'writing' ? (
              <div className="space-y-6">
                {/* Uploaded Image Preview */}
                {session.imageUrl && (
                  <div className="bg-white p-8 rounded-2xl shadow-xl border border-slate-200">
                    <h3 className="text-xl font-bold text-slate-900 mb-4 flex items-center gap-2">
                      <ImageIcon size={24} className="text-indigo-600" />
                      Uploaded Image
                    </h3>
                    <img 
                      src={session.imageUrl} 
                      alt="Uploaded note" 
                      className="w-full max-h-[500px] object-contain rounded-xl border border-slate-200"
                    />
                  </div>
                )}
                
                {/* Written Text */}
                <div className="bg-white p-8 rounded-2xl shadow-xl border border-slate-200">
                  <h3 className="text-xl font-bold text-slate-900 mb-4 flex items-center gap-2">
                    <FileText size={24} className="text-purple-600" />
                    Your Written Text
                  </h3>
                  <div className="prose max-w-none">
                    <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {session.writtenText || 'No text available'}
                    </p>
                  </div>
                </div>
              </div>
            ) : (session.videoUrl || session.audioUrl) && (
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
      {session.sessionType === 'writing' ? (
        // Writing-specific metrics
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics.grammarScore || 0)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics.grammarScore || 0}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Grammar</div>
          </div>
          <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics.vocabularyScore || 0)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics.vocabularyScore || 0}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Vocabulary</div>
          </div>
          <div className={`p-6 rounded-2xl border-2 flex flex-col items-center justify-center text-center shadow-lg ${getScoreColor(session.metrics.coherenceScore || 0)}`}>
            <div className="text-4xl font-bold mb-2">{session.metrics.coherenceScore || 0}%</div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-90">Coherence</div>
          </div>
          <div className="bg-white p-6 rounded-2xl border-2 border-blue-200 flex flex-col items-center justify-center text-center shadow-lg">
            <div className="text-4xl font-bold text-blue-600 mb-2">{session.metrics.wordsSpoken || 0}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Words</div>
          </div>
        </div>
      ) : (
        // Speaking-specific metrics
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

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left Column: Writing Analysis or Transcript */}
        <div className="lg:col-span-2 space-y-6">
          {session.sessionType === 'writing' ? (
            // Writing Analysis Section
            <>
              {/* Original Text with Error Highlighting */}
              <div className="bg-white rounded-3xl shadow-lg border border-slate-100 overflow-hidden">
                <div className="bg-slate-50 px-6 py-4 border-b border-slate-200">
                  <h2 className="font-bold text-slate-800 flex items-center gap-2">
                    <FileText size={18} className="text-indigo-600" /> Your Writing (Errors Highlighted)
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">Click on underlined words to see details</p>
                </div>
                <div className="p-8">
                  {renderHighlightedText()}
                </div>
                <div className="px-6 pb-4">
                  <div className="flex gap-4 text-xs">
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-amber-400"></span>
                      <span className="text-slate-600">Minor Error</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-orange-500"></span>
                      <span className="text-slate-600">Moderate Error</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-rose-600"></span>
                      <span className="text-slate-600">Major Error</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Error Details */}
              {session.writingErrors && session.writingErrors.length > 0 && (
                <div className="bg-white rounded-3xl shadow-lg border border-slate-100 overflow-hidden">
                  <div className="bg-slate-50 px-6 py-4 border-b border-slate-200">
                    <h2 className="font-bold text-slate-800 flex items-center gap-2">
                      <AlertTriangle size={18} className="text-rose-600" /> Error Details ({session.writingErrors.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto custom-scrollbar">
                    {session.writingErrors.map((error, idx) => (
                      <div
                        key={idx}
                        className={`p-6 transition-all cursor-pointer ${
                          activeSegmentId === idx ? 'bg-indigo-50/60' : 'hover:bg-slate-50'
                        }`}
                        onClick={() => setActiveSegmentId(idx)}
                      >
                        <div className="flex items-start gap-4">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold border ${getSeverityBadgeColor(error.severity)}`}>
                            {error.severity.toUpperCase()}
                          </span>
                          <div className="flex-1 space-y-2">
                            <div className="flex gap-2 items-start">
                              <span className="text-slate-400 text-sm">❌</span>
                              <span className={`underline ${getSeverityColor(error.severity)} text-slate-800 font-medium`}>
                                {error.errorText}
                              </span>
                            </div>
                            <div className="flex gap-2 items-start">
                              <span className="text-emerald-500 text-sm">✓</span>
                              <span className="text-emerald-700 font-semibold">{error.correction}</span>
                            </div>
                            <div className="bg-indigo-50 p-3 rounded-lg border border-indigo-100">
                              <p className="text-sm text-slate-700">
                                <span className="font-semibold text-indigo-600">Explanation:</span> {error.explanation}
                              </p>
                              <p className="text-xs text-slate-500 mt-1">
                                <span className="font-semibold">Category:</span> {error.category}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Corrected Version */}
              {session.correctedText && (
                <div className="bg-gradient-to-br from-emerald-50 to-teal-50 rounded-3xl shadow-lg border border-emerald-200 overflow-hidden">
                  <div className="bg-emerald-100 px-6 py-4 border-b border-emerald-200">
                    <h2 className="font-bold text-emerald-900 flex items-center gap-2">
                      <CheckCircle2 size={18} className="text-emerald-600" /> Corrected Version
                    </h2>
                    <p className="text-xs text-emerald-700 mt-1">This is how your text should look</p>
                  </div>
                  <div className="p-8">
                    <p className="text-slate-800 leading-relaxed text-lg whitespace-pre-wrap">
                      {session.correctedText}
                    </p>
                  </div>
                </div>
              )}
            </>
          ) : (
            // Speaking Session Transcript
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
          )}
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