import React, { useState, useRef } from 'react';
import { SessionData } from '../types';
import { analyzeWritingSession } from '../services/groqService';
import { saveSession } from '../services/storageService';
import { FileText, Sparkles, Loader2, Languages } from 'lucide-react';

interface PracticeWritingProps {
  onViewSession: (session: SessionData) => void;
}

const PracticeWriting: React.FC<PracticeWritingProps> = ({ onViewSession }) => {
  const [selectedLanguage, setSelectedLanguage] = useState<string>('');
  const [writtenText, setWrittenText] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [startTime, setStartTime] = useState<Date | null>(null);
  const [wordCount, setWordCount] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const languages = ['English', 'Spanish', 'French', 'German', 'Tamil', 'Mandarin'];

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    setWrittenText(text);
    
    // Track start time on first character
    if (text.length === 1 && !startTime) {
      setStartTime(new Date());
    }
    
    // Update word count
    const words = text.trim().split(/\s+/).filter(w => w.length > 0);
    setWordCount(words.length);
  };

  const handleSubmit = async () => {
    if (!selectedLanguage) {
      alert('Please select a language first!');
      return;
    }
    
    if (!writtenText.trim()) {
      alert('Please write something before submitting!');
      return;
    }

    if (wordCount < 10) {
      alert('Please write at least 10 words for meaningful analysis.');
      return;
    }

    setIsAnalyzing(true);

    try {
      const endTime = new Date();
      const start = startTime || endTime;
      const durationSeconds = Math.floor((endTime.getTime() - start.getTime()) / 1000);

      // Analyze the written text
      const analysisResult = await analyzeWritingSession(writtenText, selectedLanguage);

      // Create session data
      const sessionData: SessionData = {
        id: `writing-${Date.now()}`,
        date: start.toISOString(),
        startTime: start.toISOString(),
        endTime: endTime.toISOString(),
        language: selectedLanguage,
        duration: durationSeconds,
        sessionType: 'writing',
        writtenText: writtenText,
        correctedText: analysisResult.correctedText || writtenText,
        writingErrors: analysisResult.writingErrors || [],
        transcript: [], // No transcript for writing
        metrics: analysisResult.metrics || {
          totalSpeakingTime: 'N/A',
          actualDuration: 'N/A',
          speechPace: 0,
          wordsSpoken: wordCount,
          clarityScore: 0,
          confidenceScore: 0,
          fillerWordCount: 0,
          pauseCount: 0,
          sentenceCount: 0,
          grammarScore: 0,
          vocabularyScore: 0,
          coherenceScore: 0
        },
        feedback: analysisResult.feedback || {
          summary: 'No analysis available',
          strengths: [],
          improvements: [],
          actionItems: [],
          closingNote: ''
        }
      };

      // Save session
      await saveSession(sessionData);

      // View the session report
      onViewSession(sessionData);

      // Reset form
      setWrittenText('');
      setStartTime(null);
      setWordCount(0);
      setSelectedLanguage('');

    } catch (error) {
      console.error('Writing analysis failed:', error);
      alert('Failed to analyze your writing. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="h-screen bg-gradient-to-br from-purple-50 via-white to-indigo-50 overflow-y-auto">
      <div className="max-w-5xl mx-auto p-8">
        
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center text-white shadow-lg">
              <FileText size={24} />
            </div>
            <div>
              <h1 className="text-4xl font-black bg-gradient-to-r from-purple-600 to-indigo-600 bg-clip-text text-transparent">
                Practice Writing
              </h1>
              <p className="text-slate-600">Write in your target language and get AI feedback</p>
            </div>
          </div>
        </div>

        {/* Language Selection */}
        {!selectedLanguage ? (
          <div className="bg-white p-8 rounded-3xl shadow-xl border border-slate-200">
            <div className="flex items-center gap-2 mb-6">
              <Languages size={24} className="text-purple-600" />
              <h2 className="text-2xl font-bold text-slate-900">Choose Your Language</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {languages.map((lang) => (
                <button
                  key={lang}
                  onClick={() => setSelectedLanguage(lang)}
                  className="p-6 rounded-2xl border-2 border-slate-200 hover:border-purple-500 hover:bg-purple-50 transition-all group"
                >
                  <p className="text-lg font-bold text-slate-900 group-hover:text-purple-600">
                    {lang}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Language Badge */}
            <div className="flex items-center justify-between">
              <div className="px-6 py-3 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-full font-bold text-lg shadow-lg">
                Writing in {selectedLanguage}
              </div>
              <button
                onClick={() => {
                  setSelectedLanguage('');
                  setWrittenText('');
                  setStartTime(null);
                  setWordCount(0);
                }}
                className="px-4 py-2 text-slate-600 hover:text-purple-600 font-semibold transition-colors"
              >
                Change Language
              </button>
            </div>

            {/* Writing Area */}
            <div className="bg-white p-8 rounded-3xl shadow-xl border border-slate-200">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-slate-900">Your Writing</h2>
                <div className="text-sm font-semibold text-slate-600">
                  {wordCount} word{wordCount !== 1 ? 's' : ''}
                </div>
              </div>
              
              <textarea
                ref={textareaRef}
                value={writtenText}
                onChange={handleTextChange}
                placeholder={`Start writing in ${selectedLanguage}... Express your thoughts freely!`}
                className="w-full h-96 p-6 border-2 border-slate-200 rounded-2xl focus:border-purple-500 focus:ring-4 focus:ring-purple-100 outline-none resize-none text-lg leading-relaxed transition-all"
                disabled={isAnalyzing}
              />

              {/* Guidelines */}
              <div className="mt-4 p-4 bg-purple-50 rounded-xl border border-purple-200">
                <p className="text-sm text-purple-900 font-semibold mb-2">💡 Tips for Better Analysis:</p>
                <ul className="text-sm text-purple-800 space-y-1 list-disc list-inside">
                  <li>Write at least 50 words for comprehensive feedback</li>
                  <li>Use complete sentences with proper punctuation</li>
                  <li>Express your ideas naturally - don't worry about perfection!</li>
                </ul>
              </div>

              {/* Submit Button */}
              <button
                onClick={handleSubmit}
                disabled={isAnalyzing || !writtenText.trim() || wordCount < 10}
                className="mt-6 w-full py-4 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-2xl font-bold text-lg shadow-lg hover:shadow-xl hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 transition-all flex items-center justify-center gap-3"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="animate-spin" size={24} />
                    Analyzing Your Writing...
                  </>
                ) : (
                  <>
                    <Sparkles size={24} />
                    Get AI Feedback
                  </>
                )}
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default PracticeWriting;
