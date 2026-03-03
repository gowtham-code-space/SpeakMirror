import React, { useMemo, useState, useEffect } from 'react';
import { SessionData, AppView, UserProfile } from '../types';
import { PlusCircle, TrendingUp, Video, Clock, Zap, Calendar, Award, ChevronDown, Trash2, FileText } from 'lucide-react';
import { getSessions, loadSessionMedia, deleteSession } from '../services/storageService';

type DateFilter = 'today' | 'week' | 'month' | 'year' | 'custom';
type SessionTypeFilter = 'speaking' | 'writing' | 'both';

interface DashboardProps {
  user: UserProfile;
  setView: (view: AppView) => void;
  onSelectSession: (session: SessionData) => void;
}

const Dashboard: React.FC<DashboardProps> = ({ user, setView, onSelectSession }) => {
  const [sessions, setSessions] = useState<SessionData[]>(getSessions());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  
  // Refresh sessions when component mounts
  useEffect(() => {
    setSessions(getSessions());
  }, []);
  
  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent opening session when deleting
    
    if (!confirm('Are you sure you want to delete this session? This action cannot be undone.')) {
      return;
    }
    
    setDeletingId(sessionId);
    try {
      await deleteSession(sessionId);
      setSessions(getSessions()); // Refresh the list
    } catch (error) {
      console.error('Failed to delete session:', error);
      alert('Failed to delete session. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };
  
  // Debug: Log session durations
  useEffect(() => {
    if (sessions.length > 0) {
      console.log('=== DASHBOARD SESSIONS DEBUG ===');
      sessions.forEach((s, i) => {
        console.log(`Session ${i + 1}:`, {
          id: s.id,
          duration: s.duration,
          startTime: s.startTime,
          endTime: s.endTime,
          language: s.language
        });
      });
      console.log('================================');
    }
  }, [sessions]);
  const [dateFilter, setDateFilter] = useState<DateFilter>('week');
  const [sessionTypeFilter, setSessionTypeFilter] = useState<SessionTypeFilter>('both');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
  
  // Filter sessions based on date range AND session type
  const filteredSessions = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    return sessions.filter(session => {
      const sessionDate = new Date(session.startTime || session.date);
      
      // Date filter
      let passesDateFilter = false;
      switch (dateFilter) {
        case 'today':
          passesDateFilter = sessionDate >= today;
          break;
        
        case 'week':
          const weekAgo = new Date(today);
          weekAgo.setDate(weekAgo.getDate() - 7);
          passesDateFilter = sessionDate >= weekAgo;
          break;
        
        case 'month':
          const monthAgo = new Date(today);
          monthAgo.setMonth(monthAgo.getMonth() - 1);
          passesDateFilter = sessionDate >= monthAgo;
          break;
        
        case 'year':
          const yearAgo = new Date(today);
          yearAgo.setFullYear(yearAgo.getFullYear() - 1);
          passesDateFilter = sessionDate >= yearAgo;
          break;
        
        case 'custom':
          if (!customStartDate && !customEndDate) {
            passesDateFilter = true;
          } else {
            const start = customStartDate ? new Date(customStartDate) : new Date(0);
            const end = customEndDate ? new Date(customEndDate) : new Date();
            end.setHours(23, 59, 59, 999); // Include full end day
            passesDateFilter = sessionDate >= start && sessionDate <= end;
          }
          break;
        
        default:
          passesDateFilter = true;
      }
      
      // Session type filter
      const sessionType = session.sessionType || 'speaking'; // Default to speaking for old sessions
      let passesTypeFilter = false;
      if (sessionTypeFilter === 'both') {
        passesTypeFilter = true;
      } else if (sessionTypeFilter === 'speaking') {
        passesTypeFilter = sessionType === 'speaking';
      } else if (sessionTypeFilter === 'writing') {
        passesTypeFilter = sessionType === 'writing';
      }
      
      return passesDateFilter && passesTypeFilter;
    });
  }, [sessions, dateFilter, sessionTypeFilter, customStartDate, customEndDate]);
  
  // Calculate accurate stats based on filtered sessions
  const stats = useMemo(() => {
    const totalSessions = filteredSessions.length;
    
    // Separate speaking and writing sessions
    const speakingSessions = filteredSessions.filter(s => (s.sessionType || 'speaking') === 'speaking');
    const writingSessions = filteredSessions.filter(s => s.sessionType === 'writing');
    
    // Calculate average scores based on session type
    let avgConfidence = 0;
    let avgClarity = 0;
    
    if (sessionTypeFilter === 'speaking' || sessionTypeFilter === 'both') {
      if (speakingSessions.length > 0) {
        avgConfidence = Math.round(speakingSessions.reduce((acc, s) => acc + s.metrics.confidenceScore, 0) / speakingSessions.length);
        avgClarity = Math.round(speakingSessions.reduce((acc, s) => acc + s.metrics.clarityScore, 0) / speakingSessions.length);
      }
    }
    
    if (sessionTypeFilter === 'writing') {
      // For writing sessions, use grammar and vocabulary scores instead
      if (writingSessions.length > 0) {
        avgConfidence = Math.round(writingSessions.reduce((acc, s) => acc + (s.metrics.grammarScore || 0), 0) / writingSessions.length);
        avgClarity = Math.round(writingSessions.reduce((acc, s) => acc + (s.metrics.vocabularyScore || 0), 0) / writingSessions.length);
      }
    }
    
    if (sessionTypeFilter === 'both' && totalSessions > 0) {
      // Mixed view: calculate weighted average
      const speakingConfTotal = speakingSessions.reduce((acc, s) => acc + s.metrics.confidenceScore, 0);
      const writingGrammarTotal = writingSessions.reduce((acc, s) => acc + (s.metrics.grammarScore || 0), 0);
      avgConfidence = Math.round((speakingConfTotal + writingGrammarTotal) / totalSessions);
      
      const speakingClarityTotal = speakingSessions.reduce((acc, s) => acc + s.metrics.clarityScore, 0);
      const writingVocabTotal = writingSessions.reduce((acc, s) => acc + (s.metrics.vocabularyScore || 0), 0);
      avgClarity = Math.round((speakingClarityTotal + writingVocabTotal) / totalSessions);
    }
    
    // Calculate total minutes from valid durations only
    const totalSeconds = filteredSessions.reduce((acc, s) => {
      const dur = s.duration > 0 ? s.duration : 0;
      return acc + dur;
    }, 0);
    const totalHours = Math.floor(totalSeconds / 3600);
    const totalMinutes = Math.floor((totalSeconds % 3600) / 60);
    const timeLabel = totalHours > 0 
      ? `${totalHours} hr ${totalMinutes} min`
      : `${totalMinutes} min`;
    
    const totalWords = filteredSessions.reduce((acc, s) => 
      acc + (s.metrics.wordsSpoken || 0), 0
    );
    
    // Calculate streak (consecutive days with sessions) - always use all sessions for streak
    const allSessionDates = sessions
      .map(s => new Date(s.date).toDateString())
      .filter((date, idx, arr) => arr.indexOf(date) === idx)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    
    let currentStreak = 0;
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    
    if (allSessionDates.includes(today) || allSessionDates.includes(yesterday)) {
      currentStreak = 1;
      for (let i = 1; i < allSessionDates.length; i++) {
        const prevDate = new Date(allSessionDates[i - 1]);
        const currDate = new Date(allSessionDates[i]);
        const diffDays = Math.floor((prevDate.getTime() - currDate.getTime()) / 86400000);
        if (diffDays === 1) {
          currentStreak++;
        } else {
          break;
        }
      }
    }
    
    return { totalSessions, avgConfidence, avgClarity, totalMinutes, totalHours, timeLabel, totalWords, currentStreak };
  }, [filteredSessions, sessions]);

  // Calculate Aggregated Word Buckets from filtered sessions
  const aggregatedBuckets = useMemo(() => {
    const buckets = {
      positive: {} as Record<string, number>,
      negative: {} as Record<string, number>,
      technical: {} as Record<string, number>,
      emotional: {} as Record<string, number>,
      action: {} as Record<string, number>,
      fillers: {} as Record<string, number>,
      power: {} as Record<string, number>,
    };

    filteredSessions.forEach(session => {
      if (session.wordBuckets) {
        Object.entries(session.wordBuckets).forEach(([category, items]) => {
          // Normalize category key to match our local buckets keys (lowercase)
          const catKey = category.toLowerCase() as keyof typeof buckets;
          if (buckets[catKey] && Array.isArray(items)) {
            items.forEach(item => {
              const word = item.word.toLowerCase();
              buckets[catKey][word] = (buckets[catKey][word] || 0) + item.count;
            });
          }
        });
      }
    });

    // Convert to sorted arrays (top 10 per category)
    return Object.entries(buckets).reduce((acc, [category, wordMap]) => {
      acc[category as keyof typeof buckets] = Object.entries(wordMap)
        .map(([word, count]) => ({ word, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
      return acc;
    }, {} as Record<keyof typeof buckets, { word: string; count: number }[]>);
  }, [filteredSessions]);

  // Format date in IST
  const formatDateIST = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Welcome Section with SaaS-style gradient */}
      <div className="relative overflow-hidden bg-gradient-to-br from-indigo-600 via-indigo-500 to-purple-600 rounded-2xl lg:rounded-3xl p-6 lg:p-8 text-white shadow-2xl">
        <div className="absolute top-0 right-0 w-32 lg:w-64 h-32 lg:h-64 bg-white/10 rounded-full blur-3xl"></div>
        <div className="absolute bottom-0 left-0 w-24 lg:w-48 h-24 lg:h-48 bg-purple-400/20 rounded-full blur-2xl"></div>
        
        <div className="relative z-10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 lg:gap-0">
          <div>
            <h1 className="text-2xl lg:text-4xl font-bold mb-2">Welcome back, {user.name}! 👋</h1>
            <p className="text-indigo-100 text-sm lg:text-lg">Track your language mastery journey with AI-powered insights</p>
          </div>
          <button
            onClick={() => {
              setView(AppView.RECORDING);
            }}
            className="flex items-center gap-2 bg-white hover:bg-indigo-50 text-indigo-600 px-5 lg:px-6 py-2.5 lg:py-3 rounded-full font-semibold transition-all shadow-lg hover:shadow-xl hover:scale-105 transform text-sm lg:text-base whitespace-nowrap"
          >
            <Video size={18} className="lg:w-5 lg:h-5" />
            <span className="hidden sm:inline">Start Recording</span>
            <span className="sm:hidden">Record</span>
          </button>
        </div>
      </div>

      {/* Stats Cards with improved design */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="bg-gradient-to-br from-blue-50 to-blue-100 p-6 rounded-2xl shadow-sm border border-blue-200 hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <div className="p-3 bg-blue-500 text-white rounded-xl shadow-lg">
              <Video size={24} />
            </div>
            <span className="text-2xl font-bold text-blue-900">{stats.totalSessions}</span>
          </div>
          <p className="text-sm text-blue-700 font-semibold">
            {dateFilter === 'today' ? 'Today' :
             dateFilter === 'week' ? 'This Week' :
             dateFilter === 'month' ? 'This Month' :
             dateFilter === 'year' ? 'This Year' :
             'Selected Range'}
          </p>
          <p className="text-xs text-blue-600 mt-1">{stats.timeLabel} practiced</p>
        </div>

        <div className="bg-gradient-to-br from-green-50 to-emerald-100 p-6 rounded-2xl shadow-sm border border-green-200 hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <div className="p-3 bg-green-500 text-white rounded-xl shadow-lg">
              <TrendingUp size={24} />
            </div>
            <span className="text-2xl font-bold text-green-900">{stats.avgConfidence}%</span>
          </div>
          <p className="text-sm text-green-700 font-semibold">
            {sessionTypeFilter === 'writing' ? 'Avg Grammar' : 'Avg Confidence'}
          </p>
          <p className="text-xs text-green-600 mt-1">
            {sessionTypeFilter === 'writing' ? 'Vocabulary' : 'Clarity'}: {stats.avgClarity}%
          </p>
        </div>

        <div className="bg-gradient-to-br from-purple-50 to-purple-100 p-6 rounded-2xl shadow-sm border border-purple-200 hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <div className="p-3 bg-purple-500 text-white rounded-xl shadow-lg">
              <Zap size={24} />
            </div>
            <span className="text-2xl font-bold text-purple-900">{stats.currentStreak}</span>
          </div>
          <p className="text-sm text-purple-700 font-semibold">Day Streak</p>
          <p className="text-xs text-purple-600 mt-1">Keep it going! 🔥</p>
        </div>

        <div className="bg-gradient-to-br from-amber-50 to-orange-100 p-6 rounded-2xl shadow-sm border border-amber-200 hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <div className="p-3 bg-amber-500 text-white rounded-xl shadow-lg">
              <Award size={24} />
            </div>
            <span className="text-2xl font-bold text-amber-900">{stats.totalWords}</span>
          </div>
          <p className="text-sm text-amber-700 font-semibold">
            {sessionTypeFilter === 'writing' ? 'Words Written' : 'Words Spoken'}
          </p>
          <p className="text-xs text-amber-600 mt-1">
            {dateFilter === 'today' ? 'Today' :
             dateFilter === 'week' ? 'This week' :
             dateFilter === 'month' ? 'This month' :
             dateFilter === 'year' ? 'This year' :
             'In range'}
          </p>
        </div>
      </div>

      
      {/* Word Buckets Widget */}
      <div className="bg-white rounded-3xl p-6 lg:p-8 shadow-xl border border-slate-100">
        <h2 className="text-2xl font-bold text-slate-900 mb-6 flex items-center gap-2">
          <span className="text-3xl">📊</span> Word Analysis
          <span className="text-xs bg-indigo-100 text-indigo-700 px-3 py-1 rounded-full font-bold ml-2">
            From {filteredSessions.length} {filteredSessions.length === 1 ? 'session' : 'sessions'}
          </span>
        </h2>
        
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
          {[
            { key: 'positive', label: 'Positive Words', icon: '🟢', bg: 'bg-emerald-50', border: 'border-emerald-200', titleColor: 'text-emerald-900', badgeBg: 'bg-emerald-100', badgeText: 'text-emerald-800' },
            { key: 'negative', label: 'Negative Words', icon: '🔴', bg: 'bg-rose-50', border: 'border-rose-200', titleColor: 'text-rose-900', badgeBg: 'bg-rose-100', badgeText: 'text-rose-800' },
            { key: 'technical', label: 'Technical Terms', icon: '🧠', bg: 'bg-blue-50', border: 'border-blue-200', titleColor: 'text-blue-900', badgeBg: 'bg-blue-100', badgeText: 'text-blue-800' },
            { key: 'emotional', label: 'Emotional Words', icon: '😊', bg: 'bg-pink-50', border: 'border-pink-200', titleColor: 'text-pink-900', badgeBg: 'bg-pink-100', badgeText: 'text-pink-800' },
            { key: 'action', label: 'Action Verbs', icon: '⚡', bg: 'bg-amber-50', border: 'border-amber-200', titleColor: 'text-amber-900', badgeBg: 'bg-amber-100', badgeText: 'text-amber-800' },
            { key: 'fillers', label: 'Filler Words', icon: '🗣️', bg: 'bg-slate-100', border: 'border-slate-200', titleColor: 'text-slate-900', badgeBg: 'bg-slate-200', badgeText: 'text-slate-800' },
            { key: 'power', label: 'Power Words', icon: '📈', bg: 'bg-violet-50', border: 'border-violet-200', titleColor: 'text-violet-900', badgeBg: 'bg-violet-100', badgeText: 'text-violet-800' },
          ].map((cat) => {
            const words = aggregatedBuckets[cat.key as keyof typeof aggregatedBuckets] || [];
            return (
              <div key={cat.key} className={`rounded-2xl border ${cat.bg} ${cat.border} p-5 hover:shadow-lg transition-all duration-300 hover:-translate-y-1`}>
                <div className="flex items-center gap-3 mb-4 border-b border-black/5 pb-3">
                  <span className="text-2xl">{cat.icon}</span>
                  <h3 className={`font-bold ${cat.titleColor} text-lg`}>{cat.label}</h3>
                </div>
                {words.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {words.map((w, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold bg-white border border-black/5 shadow-sm text-slate-700 group cursor-default hover:bg-white/80 transition-colors">
                        {w.word}
                        <span className={`${cat.badgeBg} ${cat.badgeText} text-xs px-1.5 py-0.5 rounded-md font-bold ml-1`}>x{w.count}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-400 italic py-2">No words found yet</p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent History */}
      <div>
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold text-slate-900">Session History</h2>
          <button 
            onClick={() => setView(AppView.PROGRESS)} 
            className="text-indigo-600 text-sm font-semibold hover:text-indigo-700 hover:underline flex items-center gap-1"
          >
            View All History →
          </button>
        </div>

        {/* Date Filter Tabs */}
        <div className="mb-4 bg-white rounded-2xl p-2 shadow-sm border border-slate-200">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => { setDateFilter('today'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'today' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Today
            </button>
            <button
              onClick={() => { setDateFilter('week'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'week' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              This Week
            </button>
            <button
              onClick={() => { setDateFilter('month'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'month' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              This Month
            </button>
            <button
              onClick={() => { setDateFilter('year'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'year' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              This Year
            </button>
            <button
              onClick={() => { setDateFilter('custom'); setShowCustomDatePicker(!showCustomDatePicker); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
                dateFilter === 'custom' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Calendar size={16} />
              Custom Range
              <ChevronDown size={16} className={`transition-transform ${showCustomDatePicker ? 'rotate-180' : ''}`} />
            </button>
          </div>
          
          {/* Custom Date Picker */}
          {showCustomDatePicker && (
            <div className="mt-4 p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div className="flex flex-wrap gap-4 items-end">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-semibold text-slate-600 mb-2">From Date</label>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-semibold text-slate-600 mb-2">To Date</label>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <button
                  onClick={() => {
                    setCustomStartDate('');
                    setCustomEndDate('');
                  }}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-sm font-medium transition-colors"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Session Type Filter */}
        <div className="mb-6 bg-white rounded-2xl p-2 shadow-sm border border-slate-200">
          <div className="flex gap-2">
            <button
              onClick={() => setSessionTypeFilter('both')}
              className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                sessionTypeFilter === 'both' 
                  ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Video size={16} />
              <FileText size={16} />
              Both
            </button>
            <button
              onClick={() => setSessionTypeFilter('speaking')}
              className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                sessionTypeFilter === 'speaking' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Video size={16} />
              Speaking
            </button>
            <button
              onClick={() => setSessionTypeFilter('writing')}
              className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                sessionTypeFilter === 'writing' 
                  ? 'bg-purple-600 text-white shadow-md' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <FileText size={16} />
              Writing
            </button>
          </div>
        </div>

        {filteredSessions.length === 0 ? (
          <div className="bg-gradient-to-br from-slate-50 to-slate-100 rounded-3xl p-16 text-center border-2 border-dashed border-slate-300">
            <div className="inline-block p-6 bg-white rounded-full mb-6 shadow-lg">
              <Video className="text-slate-400" size={48} />
            </div>
            <h3 className="text-2xl font-bold text-slate-900 mb-2">
              {dateFilter === 'today' ? 'No sessions today' :
               dateFilter === 'week' ? 'No sessions this week' :
               dateFilter === 'month' ? 'No sessions this month' :
               dateFilter === 'year' ? 'No sessions this year' :
               'No sessions in selected range'}
            </h3>
            <p className="text-slate-600 max-w-md mx-auto mb-6">
              Start your language learning journey by recording your first video session.
              Get instant AI feedback on pronunciation, clarity, and confidence!
            </p>
            <button
              onClick={() => setView(AppView.RECORDING)}
              className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-full font-semibold transition-all shadow-lg"
            >
              <Video size={20} />
              Record First Session
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSessions.slice(0, 10).map((session) => {
              const sessionDate = new Date(session.startTime || session.date);
              // Duration is now properly saved in seconds from timer
              const actualDuration = session.duration || 0;
              const hrs = Math.floor(actualDuration / 3600);
              const mins = Math.floor((actualDuration % 3600) / 60);
              const secs = actualDuration % 60;
              
              const formatDuration = () => {
                if (actualDuration === 0) return 'N/A';
                const parts = [];
                if (hrs > 0) parts.push(`${hrs} hr`);
                if (mins > 0) parts.push(`${mins} min`);
                if (secs > 0 || parts.length === 0) parts.push(`${secs} sec`);
                return parts.join(' ');
              };
              
              return (
                <div 
                  key={session.id}
                  className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-lg hover:border-indigo-300 transition-all group relative"
                >
                  <div 
                    onClick={async () => {
                       const mediaUrl = await loadSessionMedia(session.id);
                       onSelectSession({ ...session, videoUrl: mediaUrl, audioUrl: mediaUrl });
                    }}
                    className="cursor-pointer"
                  >
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-4">
                        <div className={`h-14 w-14 rounded-xl flex items-center justify-center text-white shadow-lg group-hover:scale-110 transition-transform ${
                          (session.sessionType || 'speaking') === 'writing' 
                            ? 'bg-gradient-to-br from-purple-500 to-pink-600' 
                            : 'bg-gradient-to-br from-indigo-500 to-purple-600'
                        }`}>
                          {(session.sessionType || 'speaking') === 'writing' ? (
                            <FileText size={24} />
                          ) : (
                            <Video size={24} />
                          )}
                        </div>
                        <div>
                          <h3 className="font-bold text-slate-900 text-lg">
                            {session.language} Practice
                            <span className="ml-2 text-xs font-semibold px-2 py-1 rounded-full bg-slate-100 text-slate-600">
                              {(session.sessionType || 'speaking') === 'writing' ? '✍️ Writing' : '🎤 Speaking'}
                            </span>
                          </h3>
                          <div className="flex items-center gap-3 mt-1">
                            <span className="text-sm text-slate-500 flex items-center gap-1">
                              <Calendar size={14} />
                              {formatDateIST(session.startTime || session.date)}
                            </span>
                            <span className="text-sm text-slate-500 flex items-center gap-1">
                              <Clock size={14} />
                              {formatDuration()}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-6">
                        {(session.sessionType || 'speaking') === 'writing' ? (
                          // Writing session metrics
                          <>
                            <div className="text-center">
                              <p className="text-xs text-slate-400 uppercase tracking-wide font-bold mb-1">Grammar</p>
                              <p className="font-bold text-2xl text-slate-900">{session.metrics.grammarScore || 0}%</p>
                            </div>
                            <div className="text-center">
                              <p className="text-xs text-slate-400 uppercase tracking-wide font-bold mb-1">Vocabulary</p>
                              <p className="font-bold text-2xl text-slate-900">{session.metrics.vocabularyScore || 0}%</p>
                            </div>
                            <div className="text-center">
                              <p className="text-xs text-slate-400 uppercase tracking-wide font-bold mb-1">Coherence</p>
                              <p className="font-bold text-2xl text-slate-900">{session.metrics.coherenceScore || 0}%</p>
                            </div>
                            <div className={`px-4 py-2 rounded-xl text-sm font-bold shadow-sm ${
                              (session.metrics.grammarScore || 0) >= 80 ? 'bg-green-100 text-green-700 border border-green-200' :
                              (session.metrics.grammarScore || 0) >= 60 ? 'bg-yellow-100 text-yellow-700 border border-yellow-200' : 
                              'bg-red-100 text-red-700 border border-red-200'
                            }`}>
                              {(session.metrics.grammarScore || 0) >= 80 ? '🎯 Excellent' : 
                               (session.metrics.grammarScore || 0) >= 60 ? '📈 Good' : '💪 Keep Going'}
                            </div>
                          </>
                        ) : (
                          // Speaking session metrics
                          <>
                            <div className="text-center">
                              <p className="text-xs text-slate-400 uppercase tracking-wide font-bold mb-1">Confidence</p>
                              <p className="font-bold text-2xl text-slate-900">{session.metrics.confidenceScore}%</p>
                            </div>
                            <div className="text-center">
                              <p className="text-xs text-slate-400 uppercase tracking-wide font-bold mb-1">Clarity</p>
                              <p className="font-bold text-2xl text-slate-900">{session.metrics.clarityScore}%</p>
                            </div>
                            <div className={`px-4 py-2 rounded-xl text-sm font-bold shadow-sm ${
                              session.metrics.confidenceScore >= 80 ? 'bg-green-100 text-green-700 border border-green-200' :
                              session.metrics.confidenceScore >= 60 ? 'bg-yellow-100 text-yellow-700 border border-yellow-200' : 
                              session.metrics.confidenceScore > 0 ? 'bg-red-100 text-red-700 border border-red-200' :
                              'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}>
                              {session.metrics.confidenceScore >= 80 ? '🎯 Excellent' : 
                               session.metrics.confidenceScore >= 60 ? '📈 Good' : 
                               session.metrics.confidenceScore > 0 ? '💪 Keep Going' : '🔇 No Speech'}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={(e) => handleDeleteSession(session.id, e)}
                    disabled={deletingId === session.id}
                    className="absolute top-4 right-4 p-2.5 text-slate-400 hover:text-white hover:bg-rose-500 rounded-lg transition-all disabled:opacity-50 hover:scale-110 shadow-sm hover:shadow-md group/delete"
                    title="Delete session"
                  >
                    {deletingId === session.id ? (
                      <div className="animate-spin rounded-full h-5 w-5 border-2 border-slate-300 border-t-rose-500"></div>
                    ) : (
                      <Trash2 size={18} className="group-hover/delete:animate-pulse" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;