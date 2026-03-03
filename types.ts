export interface TranscriptSegment {
  timestamp: string;
  original: string;
  corrected: string;
  confidence: number; // Changed from enum to percentage (0-100)
  tip: string;
}

export interface WritingError {
  errorText: string; // The problematic text
  correction: string; // The corrected version
  explanation: string; // Explanation in English
  severity: 'minor' | 'moderate' | 'major'; // Error severity
  startIndex: number; // Start position in original text
  endIndex: number; // End position in original text
  category: string; // e.g., 'Grammar', 'Spelling', 'Punctuation', 'Style'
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
  // Writing-specific metrics
  sentenceCount?: number;
  grammarScore?: number; // 0-100
  vocabularyScore?: number; // 0-100
  coherenceScore?: number; // 0-100
}

export interface SessionFeedback {
  summary: string;
  strengths: string[];
  improvements: string[];
  actionItems: string[];
  closingNote: string;
}

export interface WordBucketItem {
  word: string;
  count: number;
}

export interface WordBuckets {
  positive: WordBucketItem[];
  negative: WordBucketItem[];
  technical: WordBucketItem[];
  emotional: WordBucketItem[];
  action: WordBucketItem[];
  fillers: WordBucketItem[];
  power: WordBucketItem[];
}

export interface SessionData {
  id: string;
  date: string;
  startTime: string; // ISO timestamp when recording started
  endTime: string; // ISO timestamp when recording ended
  language: string;
  duration: number; // in seconds (accurate calculation from start/end)
  sessionType: 'speaking' | 'writing'; // Type of practice session
  videoUrl?: string; // Blob URL for runtime video playback
  audioUrl?: string; // Extracted audio for AI processing
  imageUrl?: string; // Uploaded image URL for writing sessions
  writtenText?: string; // Original text for writing sessions
  correctedText?: string; // Fully corrected version for writing sessions
  writingErrors?: WritingError[]; // Detailed errors for writing sessions
  transcript: TranscriptSegment[];
  metrics: SessionMetrics;
  feedback: SessionFeedback;
  wordBuckets?: WordBuckets;
}

export interface UserProfile {
  name: string;
  languages: string[];
}

export enum AppView {
  DASHBOARD = 'DASHBOARD',
  RECORDING = 'RECORDING',
  WRITING = 'WRITING',
  SESSION_REPORT = 'SESSION_REPORT',
  PROGRESS = 'PROGRESS'
}