import React, { useState } from 'react';
import { Video, BarChart2, Home, Settings, FileText } from 'lucide-react';
import { AppView, SessionData } from './types';
import { getProfile } from './services/storageService';
import Dashboard from './pages/Dashboard';
import RecordingSession from './pages/RecordingSession';
import PracticeWriting from './pages/PracticeWriting';
import SessionReport from './pages/SessionReport';
import Progress from './pages/Progress';

const App = () => {
  const [currentView, setCurrentView] = useState<AppView>(AppView.DASHBOARD);
  const [selectedSession, setSelectedSession] = useState<SessionData | null>(null);
  const [userProfile, setUserProfile] = useState(getProfile());
  const handleSessionComplete = (session: SessionData) => {
    setSelectedSession(session);
    setCurrentView(AppView.SESSION_REPORT);
  };

  const handleSelectSession = (session: SessionData) => {
    setSelectedSession(session);
    setCurrentView(AppView.SESSION_REPORT);
  };

  const renderContent = () => {
    switch (currentView) {
      case AppView.DASHBOARD:
        return (
          <Dashboard 
            user={userProfile} 
            setView={setCurrentView} 
            onSelectSession={handleSelectSession}
          />
        );
      case AppView.RECORDING:
        return (
          <RecordingSession 
            setView={setCurrentView} 
            onSessionComplete={handleSessionComplete} 
          />
        );
      case AppView.WRITING:
        return (
          <PracticeWriting 
            onViewSession={handleSelectSession}
          />
        );
      case AppView.SESSION_REPORT:
        return selectedSession ? (
          <SessionReport 
            session={selectedSession} 
            onBack={() => setCurrentView(AppView.DASHBOARD)} 
          />
        ) : <Dashboard user={userProfile} setView={setCurrentView} onSelectSession={handleSelectSession} />;
      case AppView.PROGRESS:
        return <Progress setView={setCurrentView} />;
      default:
        return <Dashboard user={userProfile} setView={setCurrentView} onSelectSession={handleSelectSession} />;
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      {/* Sidebar Navigation */}
      <aside className="w-20 lg:w-64 bg-white border-r border-slate-200 fixed h-full z-10 hidden md:flex flex-col justify-between py-8 shadow-sm">
        <div className="px-4 lg:px-8">
          <div className="flex items-center gap-3 text-indigo-600 mb-12">
            <div className="h-10 w-10 bg-gradient-to-br from-indigo-600 to-purple-600 rounded-xl flex items-center justify-center">
              <Video className="h-6 w-6 text-white" strokeWidth={2.5} />
            </div>
            <span className="font-bold text-xl hidden lg:block tracking-tight bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">SpeakMirror</span>
          </div>

          <nav className="space-y-2">
            <button 
              onClick={() => setCurrentView(AppView.DASHBOARD)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-medium ${currentView === AppView.DASHBOARD ? 'bg-indigo-50 text-indigo-700 shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Home size={20} />
              <span className="hidden lg:block">Dashboard</span>
            </button>
            <button 
              onClick={() => setCurrentView(AppView.PROGRESS)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-medium ${currentView === AppView.PROGRESS ? 'bg-indigo-50 text-indigo-700 shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <BarChart2 size={20} />
              <span className="hidden lg:block">Progress</span>
            </button>
            <button 
              onClick={() => setCurrentView(AppView.RECORDING)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-medium ${currentView === AppView.RECORDING ? 'bg-indigo-50 text-indigo-700 shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <Video size={20} />
              <span className="hidden lg:block">Record Speaking</span>
            </button>
            <button 
              onClick={() => setCurrentView(AppView.WRITING)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-medium ${currentView === AppView.WRITING ? 'bg-indigo-50 text-indigo-700 shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              <FileText size={20} />
              <span className="hidden lg:block">Practice Writing</span>
            </button>
          </nav>
        </div>

        <div className="px-4 lg:px-8 space-y-3">
          <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-2xl p-4 text-center lg:text-left shadow-lg">
             <div className="hidden lg:block">
                 <p className="text-white text-sm font-semibold">Pro Plan</p>
                 <p className="text-slate-400 text-xs mt-1">AI Coaching Active ✨</p>
             </div>
             <Settings className="text-slate-400 mt-2 lg:mt-0 lg:absolute lg:top-4 lg:right-4 h-4 w-4" />
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 md:ml-20 lg:ml-64 p-4 lg:p-12 mb-20 md:mb-0 transition-all">
        {renderContent()}
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 p-4 flex justify-around z-20 shadow-lg">
          <button onClick={() => setCurrentView(AppView.DASHBOARD)} className={`${currentView === AppView.DASHBOARD ? 'text-indigo-600' : 'text-slate-400'}`}>
            <Home size={24} />
          </button>
          <button onClick={() => setCurrentView(AppView.RECORDING)} className={`${currentView === AppView.RECORDING ? 'text-indigo-600' : 'text-slate-400'}`}>
            <Video size={24} />
          </button>
          <button 
            onClick={() => {
              setCurrentView(AppView.WRITING);
            }} 
            className="bg-gradient-to-br from-purple-600 to-indigo-600 text-white p-3 rounded-full -mt-8 shadow-xl border-4 border-white"
          >
            <FileText size={24} />
          </button>
          <button onClick={() => setCurrentView(AppView.PROGRESS)} className={`${currentView === AppView.PROGRESS ? 'text-indigo-600' : 'text-slate-400'}`}>
            <BarChart2 size={24} />
          </button>
      </nav>
    </div>
  );
};

export default App;