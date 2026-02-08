import React, { useState, useMemo } from 'react';
import { getSessions } from '../services/storageService';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { AppView } from '../types';
import { ArrowLeft, Calendar, ChevronDown, Video, TrendingUp, Zap, Award, FileText } from 'lucide-react';

type DateFilter = 'today' | 'week' | 'month' | 'year' | 'custom';
type SessionTypeFilter = 'speaking' | 'writing' | 'both';

interface ProgressProps {
  setView: (view: AppView) => void;
}

// Custom Tooltip to ensure dynamic data visibility
const CustomTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    const metricName = payload[0].name;
    
    const getColor = (name: string) => {
      switch(name) {
        case 'confidence': return 'text-indigo-600';
        case 'clarity': return 'text-emerald-500';
        case 'grammar': return 'text-blue-600';
        case 'vocabulary': return 'text-purple-600';
        case 'coherence': return 'text-teal-600';
        default: return 'text-slate-600';
      }
    };
    
    // pointer-events-none prevents the tooltip from capturing mouse events, 
    // which can cause the chart to 'lose' hover state and get stuck.
    return (
      <div className="bg-white p-4 rounded-xl shadow-lg border border-slate-100 min-w-[140px] pointer-events-none select-none">
        <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">{data.date}</p>
        
        <div className="flex items-center justify-between gap-4">
             <span className="text-sm font-medium text-slate-600 capitalize">{metricName}</span>
             <span className={`text-xl font-bold ${getColor(metricName)}`}>
                {payload[0].value}%
             </span>
        </div>
        
        <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-400">Language</span>
            <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">{data.language}</span>
        </div>
      </div>
    );
  }
  return null;
};

const Progress: React.FC<ProgressProps> = ({ setView }) => {
  const allSessions = getSessions();
  
  // Filter states
  const [dateFilter, setDateFilter] = useState<DateFilter>('week');
  const [sessionTypeFilter, setSessionTypeFilter] = useState<SessionTypeFilter>('both');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
  
  // Get unique languages
  const languages = useMemo(() => {
    const langs = new Set(allSessions.map(s => s.language));
    return ['all', ...Array.from(langs)];
  }, [allSessions]);
  
  // Filter sessions based on date, language, and session type
  const filteredSessions = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    return allSessions.filter(session => {
      const sessionDate = new Date(session.startTime || session.date);
      
      // Language filter
      if (selectedLanguage !== 'all' && session.language !== selectedLanguage) {
        return false;
      }
      
      // Session type filter
      const sessionType = session.sessionType || 'speaking';
      if (sessionTypeFilter !== 'both') {
        if (sessionTypeFilter === 'speaking' && sessionType !== 'speaking') return false;
        if (sessionTypeFilter === 'writing' && sessionType !== 'writing') return false;
      }
      
      // Date filter
      switch (dateFilter) {
        case 'today':
          return sessionDate >= today;
        
        case 'week':
          const weekAgo = new Date(today);
          weekAgo.setDate(weekAgo.getDate() - 7);
          return sessionDate >= weekAgo;
        
        case 'month':
          const monthAgo = new Date(today);
          monthAgo.setMonth(monthAgo.getMonth() - 1);
          return sessionDate >= monthAgo;
        
        case 'year':
          const yearAgo = new Date(today);
          yearAgo.setFullYear(yearAgo.getFullYear() - 1);
          return sessionDate >= yearAgo;
        
        case 'custom':
          if (!customStartDate && !customEndDate) return true;
          const start = customStartDate ? new Date(customStartDate) : new Date(0);
          const end = customEndDate ? new Date(customEndDate) : new Date();
          end.setHours(23, 59, 59, 999);
          return sessionDate >= start && sessionDate <= end;
        
        default:
          return true;
      }
    });
  }, [allSessions, dateFilter, sessionTypeFilter, selectedLanguage, customStartDate, customEndDate]);
  
  // Separate sessions by type
  const speakingSessions = useMemo(() => 
    filteredSessions.filter(s => (s.sessionType || 'speaking') === 'speaking'),
    [filteredSessions]
  );
  
  const writingSessions = useMemo(() => 
    filteredSessions.filter(s => s.sessionType === 'writing'),
    [filteredSessions]
  );

  // Calculate stats based on filtered sessions
  const stats = useMemo(() => {
    const totalSessions = filteredSessions.length;
    const speakingCount = speakingSessions.length;
    const writingCount = writingSessions.length;
    
    // Speaking metrics
    const avgConfidence = speakingCount > 0 
      ? Math.round(speakingSessions.reduce((acc, s) => acc + s.metrics.confidenceScore, 0) / speakingCount)
      : 0;
    
    const avgClarity = speakingCount > 0
      ? Math.round(speakingSessions.reduce((acc, s) => acc + s.metrics.clarityScore, 0) / speakingCount)
      : 0;
    
    // Writing metrics
    const avgGrammar = writingCount > 0
      ? Math.round(writingSessions.reduce((acc, s) => acc + (s.metrics.grammarScore || 0), 0) / writingCount)
      : 0;
    
    const avgVocabulary = writingCount > 0
      ? Math.round(writingSessions.reduce((acc, s) => acc + (s.metrics.vocabularyScore || 0), 0) / writingCount)
      : 0;
    
    const avgCoherence = writingCount > 0
      ? Math.round(writingSessions.reduce((acc, s) => acc + (s.metrics.coherenceScore || 0), 0) / writingCount)
      : 0;
    
    const totalSeconds = filteredSessions.reduce((acc, s) => acc + s.duration, 0);
    const totalHours = Math.floor(totalSeconds / 3600);
    const totalMinutes = Math.floor((totalSeconds % 3600) / 60);
    
    const timeLabel = totalHours > 0 
      ? `${totalHours} hr ${totalMinutes} min`
      : `${totalMinutes} min`;
    
    const totalWords = filteredSessions.reduce((acc, s) => 
      acc + (s.metrics.wordsSpoken || 0), 0
    );
    
    return { 
      totalSessions, 
      speakingCount, 
      writingCount,
      avgConfidence, 
      avgClarity, 
      avgGrammar,
      avgVocabulary,
      avgCoherence,
      totalMinutes, 
      totalHours, 
      timeLabel, 
      totalWords 
    };
  }, [filteredSessions, speakingSessions, writingSessions]);
  
  // Sort by date (oldest first for graph)
  const sortedSpeaking = speakingSessions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const sortedWriting = writingSessions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  
  const speakingChartData = sortedSpeaking.map((s, index) => ({
    name: `S${index + 1}`,
    date: new Date(s.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    confidence: s.metrics.confidenceScore,
    clarity: s.metrics.clarityScore,
    language: s.language
  }));
  
  const writingChartData = sortedWriting.map((s, index) => ({
    name: `W${index + 1}`,
    date: new Date(s.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    grammar: s.metrics.grammarScore || 0,
    vocabulary: s.metrics.vocabularyScore || 0,
    coherence: s.metrics.coherenceScore || 0,
    language: s.language
  }));

  return (
    <div className="animate-fade-in space-y-6 lg:space-y-8">
      <div className="flex items-center gap-4">
        <button onClick={() => setView(AppView.DASHBOARD)} className="p-2 hover:bg-white rounded-full transition-colors text-slate-600">
          <ArrowLeft size={18} className="lg:w-5 lg:h-5" />
        </button>
        <h1 className="text-2xl lg:text-3xl font-bold text-slate-900">Your Progress</h1>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl lg:rounded-2xl p-4 lg:p-6 shadow-sm border border-slate-200 space-y-4">
        {/* Date Filter Tabs */}
        <div>
          <label className="block text-xs lg:text-sm font-bold text-slate-700 mb-3">Time Period</label>
          <div className="flex overflow-x-auto gap-2 pb-2 scrollbar-hide">
            <button
              onClick={() => { setDateFilter('today'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'today' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Today
            </button>
            <button
              onClick={() => { setDateFilter('week'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'week' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              This Week
            </button>
            <button
              onClick={() => { setDateFilter('month'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'month' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              This Month
            </button>
            <button
              onClick={() => { setDateFilter('year'); setShowCustomDatePicker(false); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                dateFilter === 'year' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              This Year
            </button>
            <button
              onClick={() => { setDateFilter('custom'); setShowCustomDatePicker(!showCustomDatePicker); }}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
                dateFilter === 'custom' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
        
        {/* Language Filter */}
        <div>
          <label className="block text-xs lg:text-sm font-bold text-slate-700 mb-3">Filter by Language</label>
          <select
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
            className="w-full sm:w-64 px-3 lg:px-4 py-2 lg:py-2.5 bg-white border border-slate-200 hover:border-indigo-300 rounded-xl text-xs lg:text-sm font-semibold text-slate-700 shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer transition-all capitalize"
          >
            <option value="all">🌍 All Languages</option>
            <option value="English">🇬🇧 English</option>
            <option value="Tamil">🇮🇳 Tamil (தமிழ்)</option>
            <option value="Spanish">🇪🇸 Spanish</option>
            <option value="French">🇫🇷 French</option>
            <option value="Mandarin">🇨🇳 Mandarin</option>
            <option value="German">🇩🇪 German</option>
          </select>
        </div>

        {/* Session Type Filter */}
        <div>
          <label className="block text-xs lg:text-sm font-bold text-slate-700 mb-3">Session Type</label>
          <div className="flex gap-2">
            <button
              onClick={() => setSessionTypeFilter('both')}
              className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                sessionTypeFilter === 'both' 
                  ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <FileText size={16} />
              Writing
            </button>
          </div>
        </div>
      </div>
      
      {/* Stats Cards */}
      {sessionTypeFilter === 'both' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="bg-gradient-to-br from-blue-50 to-blue-100 p-6 rounded-2xl shadow-sm border border-blue-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-blue-500 text-white rounded-xl shadow-lg">
                <Video size={24} />
              </div>
              <span className="text-2xl font-bold text-blue-900">{stats.totalSessions}</span>
            </div>
            <p className="text-sm text-blue-700 font-semibold">Total Sessions</p>
            <p className="text-xs text-blue-600 mt-1">{stats.timeLabel}</p>
          </div>

          <div className="bg-gradient-to-br from-indigo-50 to-indigo-100 p-6 rounded-2xl shadow-sm border border-indigo-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-indigo-500 text-white rounded-xl shadow-lg">
                <Video size={24} />
              </div>
              <span className="text-2xl font-bold text-indigo-900">{stats.speakingCount}</span>
            </div>
            <p className="text-sm text-indigo-700 font-semibold">Speaking Sessions</p>
            <p className="text-xs text-indigo-600 mt-1">Avg: {stats.avgConfidence}%</p>
          </div>

          <div className="bg-gradient-to-br from-purple-50 to-purple-100 p-6 rounded-2xl shadow-sm border border-purple-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-purple-500 text-white rounded-xl shadow-lg">
                <FileText size={24} />
              </div>
              <span className="text-2xl font-bold text-purple-900">{stats.writingCount}</span>
            </div>
            <p className="text-sm text-purple-700 font-semibold">Writing Sessions</p>
            <p className="text-xs text-purple-600 mt-1">Avg: {stats.avgGrammar}%</p>
          </div>

          <div className="bg-gradient-to-br from-amber-50 to-orange-100 p-6 rounded-2xl shadow-sm border border-amber-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-amber-500 text-white rounded-xl shadow-lg">
                <Award size={24} />
              </div>
              <span className="text-2xl font-bold text-amber-900">{stats.totalWords}</span>
            </div>
            <p className="text-sm text-amber-700 font-semibold">Total Words</p>
            <p className="text-xs text-amber-600 mt-1">All sessions</p>
          </div>
        </div>
      )}

      {sessionTypeFilter === 'speaking' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="bg-gradient-to-br from-blue-50 to-blue-100 p-6 rounded-2xl shadow-sm border border-blue-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-blue-500 text-white rounded-xl shadow-lg">
                <Video size={24} />
              </div>
              <span className="text-2xl font-bold text-blue-900">{stats.speakingCount}</span>
            </div>
            <p className="text-sm text-blue-700 font-semibold">Total Sessions</p>
            <p className="text-xs text-blue-600 mt-1">{stats.timeLabel}</p>
          </div>

          <div className="bg-gradient-to-br from-green-50 to-emerald-100 p-6 rounded-2xl shadow-sm border border-green-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-green-500 text-white rounded-xl shadow-lg">
                <TrendingUp size={24} />
              </div>
              <span className="text-2xl font-bold text-green-900">{stats.avgConfidence}%</span>
            </div>
            <p className="text-sm text-green-700 font-semibold">Avg Confidence</p>
            <p className="text-xs text-green-600 mt-1">Speaking quality</p>
          </div>

          <div className="bg-gradient-to-br from-purple-50 to-purple-100 p-6 rounded-2xl shadow-sm border border-purple-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-purple-500 text-white rounded-xl shadow-lg">
                <Zap size={24} />
              </div>
              <span className="text-2xl font-bold text-purple-900">{stats.avgClarity}%</span>
            </div>
            <p className="text-sm text-purple-700 font-semibold">Avg Clarity</p>
            <p className="text-xs text-purple-600 mt-1">Speech quality</p>
          </div>

          <div className="bg-gradient-to-br from-amber-50 to-orange-100 p-6 rounded-2xl shadow-sm border border-amber-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-amber-500 text-white rounded-xl shadow-lg">
                <Award size={24} />
              </div>
              <span className="text-2xl font-bold text-amber-900">{stats.totalWords}</span>
            </div>
            <p className="text-sm text-amber-700 font-semibold">Words Spoken</p>
            <p className="text-xs text-amber-600 mt-1">Total count</p>
          </div>
        </div>
      )}

      {sessionTypeFilter === 'writing' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="bg-gradient-to-br from-purple-50 to-purple-100 p-6 rounded-2xl shadow-sm border border-purple-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-purple-500 text-white rounded-xl shadow-lg">
                <FileText size={24} />
              </div>
              <span className="text-2xl font-bold text-purple-900">{stats.writingCount}</span>
            </div>
            <p className="text-sm text-purple-700 font-semibold">Total Sessions</p>
            <p className="text-xs text-purple-600 mt-1">{stats.timeLabel}</p>
          </div>

          <div className="bg-gradient-to-br from-blue-50 to-blue-100 p-6 rounded-2xl shadow-sm border border-blue-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-blue-500 text-white rounded-xl shadow-lg">
                <TrendingUp size={24} />
              </div>
              <span className="text-2xl font-bold text-blue-900">{stats.avgGrammar}%</span>
            </div>
            <p className="text-sm text-blue-700 font-semibold">Avg Grammar</p>
            <p className="text-xs text-blue-600 mt-1">Writing quality</p>
          </div>

          <div className="bg-gradient-to-br from-indigo-50 to-indigo-100 p-6 rounded-2xl shadow-sm border border-indigo-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-indigo-500 text-white rounded-xl shadow-lg">
                <Zap size={24} />
              </div>
              <span className="text-2xl font-bold text-indigo-900">{stats.avgVocabulary}%</span>
            </div>
            <p className="text-sm text-indigo-700 font-semibold">Avg Vocabulary</p>
            <p className="text-xs text-indigo-600 mt-1">Word choice</p>
          </div>

          <div className="bg-gradient-to-br from-teal-50 to-teal-100 p-6 rounded-2xl shadow-sm border border-teal-200">
            <div className="flex items-center justify-between mb-3">
              <div className="p-3 bg-teal-500 text-white rounded-xl shadow-lg">
                <Award size={24} />
              </div>
              <span className="text-2xl font-bold text-teal-900">{stats.avgCoherence}%</span>
            </div>
            <p className="text-sm text-teal-700 font-semibold">Avg Coherence</p>
            <p className="text-xs text-teal-600 mt-1">Text flow</p>
          </div>
        </div>
      )}

      {/* Speaking Sessions Charts */}
      {(sessionTypeFilter === 'speaking' || sessionTypeFilter === 'both') && speakingChartData.length > 0 && (
        <>
          <div className="flex items-center gap-2 mb-4">
            <Video size={20} className="text-indigo-600" />
            <h2 className="text-xl font-bold text-slate-900">Speaking Performance</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-[400px] flex flex-col overflow-hidden relative">
              <h3 className="font-semibold text-slate-800 mb-6 shrink-0">Confidence Trend</h3>
              <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar">
                <div style={{ minWidth: (speakingChartData.length * 60) + "px", height: "100%" }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={speakingChartData} margin={{ right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} interval={0} />
                        <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} />
                        <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#cbd5e1', strokeWidth: 1 }} wrapperStyle={{ pointerEvents: 'none' }} />
                        <Line 
                            type="monotone" 
                            dataKey="confidence" 
                            stroke="#4f46e5" 
                            strokeWidth={3}
                            dot={{ fill: '#4f46e5', strokeWidth: 2, r: 4, stroke: '#fff' }}
                            activeDot={{ r: 6, stroke: '#4f46e5', strokeWidth: 4, fill: '#fff' }}
                            animationDuration={1500}
                        />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-[400px] flex flex-col overflow-hidden relative">
              <h3 className="font-semibold text-slate-800 mb-6 shrink-0">Clarity vs Sessions</h3>
              <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar">
                <div style={{ minWidth: (speakingChartData.length * 60) + "px", height: "100%" }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={speakingChartData} margin={{ right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} interval={0} />
                        <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} />
                        <Tooltip content={<CustomTooltip />} cursor={{fill: '#f1f5f9'}} wrapperStyle={{ pointerEvents: 'none' }} />
                        <Bar 
                            dataKey="clarity" 
                            fill="#10b981" 
                            radius={[6, 6, 0, 0]} 
                            barSize={40} 
                            animationDuration={1500}
                        />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Writing Sessions Charts */}
      {(sessionTypeFilter === 'writing' || sessionTypeFilter === 'both') && writingChartData.length > 0 && (
        <>
          <div className="flex items-center gap-2 mb-4">
            <FileText size={20} className="text-purple-600" />
            <h2 className="text-xl font-bold text-slate-900">Writing Performance</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-[400px] flex flex-col overflow-hidden relative">
              <h3 className="font-semibold text-slate-800 mb-6 shrink-0">Grammar Score</h3>
              <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar">
                <div style={{ minWidth: (writingChartData.length * 60) + "px", height: "100%" }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={writingChartData} margin={{ right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} interval={0} />
                        <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} />
                        <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#cbd5e1', strokeWidth: 1 }} wrapperStyle={{ pointerEvents: 'none' }} />
                        <Line 
                            type="monotone" 
                            dataKey="grammar" 
                            stroke="#3b82f6" 
                            strokeWidth={3}
                            dot={{ fill: '#3b82f6', strokeWidth: 2, r: 4, stroke: '#fff' }}
                            activeDot={{ r: 6, stroke: '#3b82f6', strokeWidth: 4, fill: '#fff' }}
                            animationDuration={1500}
                        />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-[400px] flex flex-col overflow-hidden relative">
              <h3 className="font-semibold text-slate-800 mb-6 shrink-0">Vocabulary Score</h3>
              <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar">
                <div style={{ minWidth: (writingChartData.length * 60) + "px", height: "100%" }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={writingChartData} margin={{ right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} interval={0} />
                        <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} />
                        <Tooltip content={<CustomTooltip />} cursor={{fill: '#f1f5f9'}} wrapperStyle={{ pointerEvents: 'none' }} />
                        <Bar 
                            dataKey="vocabulary" 
                            fill="#8b5cf6" 
                            radius={[6, 6, 0, 0]} 
                            barSize={40} 
                            animationDuration={1500}
                        />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-[400px] flex flex-col overflow-hidden relative">
              <h3 className="font-semibold text-slate-800 mb-6 shrink-0">Coherence Score</h3>
              <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar">
                <div style={{ minWidth: (writingChartData.length * 60) + "px", height: "100%" }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={writingChartData} margin={{ right: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} interval={0} />
                        <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} />
                        <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#cbd5e1', strokeWidth: 1 }} wrapperStyle={{ pointerEvents: 'none' }} />
                        <Line 
                            type="monotone" 
                            dataKey="coherence" 
                            stroke="#14b8a6" 
                            strokeWidth={3}
                            dot={{ fill: '#14b8a6', strokeWidth: 2, r: 4, stroke: '#fff' }}
                            activeDot={{ r: 6, stroke: '#14b8a6', strokeWidth: 4, fill: '#fff' }}
                            animationDuration={1500}
                        />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default Progress;