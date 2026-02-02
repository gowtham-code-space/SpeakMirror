export interface TranscriptSegment {
  timestamp: string;
  original: string;
  corrected: string;
  confidence: number; // Changed from enum to percentage (0-100)
  tip: string;
}

export interface SessionMetrics {
  totalSpeakingTime: string;
  actualDuration: string; // Formatted accurate duration
  speechPace: number; // Words Per Minute (WPM)
  wordsSpoken: number; // Total word count
  clarityScore: number; // 1-100
  confidenceScore: number; // 1-100
  fillerWordCount: number;
  pauseCount: number; // Number of significant pauses
}

export interface SessionFeedback {
  summary: string;
  strengths: string[];
  improvements: string[];
  actionItems: string[];
  closingNote: string;
}

export interface SessionData {
  id: string;
  date: string;
  startTime: string; // ISO timestamp when recording started
  endTime: string; // ISO timestamp when recording ended
  language: string;
  duration: number; // in seconds (accurate calculation from start/end)
  videoUrl?: string; // Blob URL for runtime video playback
  audioUrl?: string; // Extracted audio for AI processing
  transcript: TranscriptSegment[];
  metrics: SessionMetrics;
  feedback: SessionFeedback;
}

export interface UserProfile {
  name: string;
  languages: string[];
}

export enum AppView {
  DASHBOARD = 'DASHBOARD',
  RECORDING = 'RECORDING',
  SESSION_REPORT = 'SESSION_REPORT',
  PROGRESS = 'PROGRESS'
}