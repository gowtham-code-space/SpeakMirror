import Groq from "groq-sdk";
import { SessionData } from "../types";

// Initialize Groq Client
const groq = new Groq({ 
  apiKey: process.env.GROQ_API_KEY || process.env.API_KEY,
  dangerouslyAllowBrowser: true 
});

// Helper to convert Blob to Base64 (Keep existing helper)
export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      // Remove data url prefix (e.g. "data:audio/webm;base64,")
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

// Helper: Convert Base64 to File for Groq Whisper
const base64ToFile = (base64: string, filename: string, mimeType: string): File => {
  const byteCharacters = atob(base64);
  const byteArrays = [];

  for (let offset = 0; offset < byteCharacters.length; offset += 512) {
    const slice = byteCharacters.slice(offset, offset + 512);
    const byteNumbers = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
        byteNumbers[i] = slice.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    byteArrays.push(byteArray);
  }

  const blob = new Blob(byteArrays, { type: mimeType });
  return new File([blob], filename, { type: mimeType });
};

export const analyzeAudioSession = async (
  audioBase64: string,
  language: string,
  mimeType: string = 'audio/webm'
): Promise<Partial<SessionData>> => {
  
  try {
    // Step 1: Transcribe Audio using Groq Whisper (WITH TIMEOUT)
    // Force extension based on mimeType to help API detect format if header is ambiguous
    const ext = mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' : 'webm';
    const audioFile = base64ToFile(audioBase64, `audio.${ext}`, mimeType);
    
    let structuredTranscript = "";

    // Map language name to ISO code
    const languageMap: Record<string, string> = {
        'English': 'en',
        'Tamil': 'ta',
        'Spanish': 'es',
        'French': 'fr',
        'Mandarin': 'zh',
        'German': 'de'
    };
    
    // Default to 'en' if not found
    const isoLanguage = languageMap[language] || 'en';

    // Add timeout wrapper for transcription (30 seconds - optimized for speed)
    const transcriptionPromise = groq.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-large-v3-turbo",
      language: isoLanguage,
      response_format: "verbose_json",
      prompt: `${language} practice session. Transcribe accurately.`,
      temperature: 0.0
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Transcription timeout (>30s). Try a shorter recording.")), 30000)
    );

    const transcriptionCompletion = await Promise.race([
      transcriptionPromise,
      timeoutPromise
    ]) as any;

    const data = transcriptionCompletion as any;
    if (!data.segments && !data.text) {
      throw new Error("Transcription failed or was empty.");
    }

    if (data.segments) {
      structuredTranscript = data.segments.map((s: any) => {
      const start = new Date(s.start * 1000).toISOString().substr(14, 5);
      const end = new Date(s.end * 1000).toISOString().substr(14, 5);
      return `[${start}-${end}] ${s.text}`;
      }).join("\n");
    } else {
      structuredTranscript = data.text;
    }

    // Step 2: Analyze Transcript using fast 8B model (WITH TIMEOUT)
    const modelName = 'llama-3.1-8b-instant';
    
    const systemPrompt = `You are a ${language} speech coach analyzing a practice session. Your task is to provide comprehensive feedback.

CRITICAL REQUIREMENTS:
1. All tips/explanations MUST be in ENGLISH
2. All corrections MUST be in ${language}
3. You MUST calculate ACTUAL scores (never use 0 unless speech is completely inaudible)
4. Confidence score: Based on fluency, hesitation, pace, and certainty in speech
5. Clarity score: Based on pronunciation, articulation, and intelligibility
6. Each transcript segment MUST have a confidence score (typically 60-95 for normal speech)
7. You MUST provide at least 2-3 strengths and 2-3 improvements
8. The closingNote MUST be a detailed, encouraging paragraph (minimum 2 sentences)

SCORING GUIDELINES:
- Confidence 85-100: Fluent, no hesitation, natural pace
- Confidence 70-84: Generally confident but some hesitation
- Confidence 50-69: Noticeable hesitation or uncertainty
- Confidence below 50: Very hesitant or choppy speech

- Clarity 85-100: Crystal clear pronunciation
- Clarity 70-84: Clear with minor lapses
- Clarity 50-69: Understandable but some unclear parts
- Clarity below 50: Difficult to understand

Output this EXACT JSON structure (NO PLACEHOLDERS, ALL FIELDS REQUIRED):
{
  "transcript": [
    {
      "timestamp": "MM:SS",
      "original": "exact spoken text",
      "corrected": "grammatically correct version in ${language}",
      "confidence": 75,
      "tip": "specific coaching tip in ENGLISH"
    }
  ],
  "metrics": {
    "totalSpeakingTime": "Xm Ys",
    "actualDuration": "Xm Ys",
    "speechPace": 120,
    "wordsSpoken": 50,
    "clarityScore": 78,
    "confidenceScore": 82,
    "fillerWordCount": 3,
    "pauseCount": 5
  },
  "feedback": {
    "summary": "Brief topic summary (what they talked about)",
    "strengths": ["Strength 1", "Strength 2", "Strength 3"],
    "improvements": ["Area to improve 1", "Area to improve 2"],
    "actionItems": ["Practice tip 1", "Practice tip 2"],
    "closingNote": "Detailed encouraging paragraph with specific feedback and motivation"
  }
}`;

    const userPrompt = `Here is the raw transcript with timestamps of the session:\n\n${structuredTranscript}`;

    // Wrap LLM completion in timeout (20 seconds - optimized for speed)
    const analysisPromise = groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      model: modelName,
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 3000
    });

    const analysisTimeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Analysis timeout (>30s). Using simplified analysis.")), 30000)
    );

    const completion = await Promise.race([
      analysisPromise,
      analysisTimeoutPromise
    ]) as any;

    const content = completion.choices[0]?.message?.content;
    if (!content) throw new Error("No analysis response from AI");

    console.log('=== RAW AI RESPONSE ===');
    console.log(content);
    console.log('=======================');

    const parsedResult = JSON.parse(content) as Partial<SessionData>;
    
    console.log('=== PARSED RESULT ===');
    console.log('Transcript length:', parsedResult.transcript?.length || 0);
    console.log('Metrics:', JSON.stringify(parsedResult.metrics, null, 2));
    console.log('Feedback:', JSON.stringify(parsedResult.feedback, null, 2));
    console.log('====================');
    
    // Fix missing confidence scores in transcript segments
    if (parsedResult.transcript && parsedResult.transcript.length > 0) {
      parsedResult.transcript = parsedResult.transcript.map(seg => ({
        ...seg,
        confidence: (seg.confidence && seg.confidence > 0 && seg.confidence <= 100) 
          ? seg.confidence 
          : 75 // Default to 75% if missing or invalid
      }));
      console.log('Ensured all transcript segments have valid confidence scores');
    }
    
    // VALIDATION: Ensure confidence and clarity scores are extracted from transcript
    // If no speech detected, return 0 instead of arbitrary fallback
    if (parsedResult.metrics) {
      const confidence = parsedResult.metrics.confidenceScore;
      const clarity = parsedResult.metrics.clarityScore;
      const hasTranscript = parsedResult.transcript && parsedResult.transcript.length > 0;
      
      // Calculate baseline scores from transcript segments if available
      let calculatedConfidence = 0;
      let calculatedClarity = 0;
      
      if (hasTranscript) {
        // Calculate from individual segment confidence scores
        const validSegments = parsedResult.transcript.filter(seg => 
          seg.confidence && seg.confidence > 0 && seg.confidence <= 100
        );
        
        if (validSegments.length > 0) {
          calculatedConfidence = Math.round(
            validSegments.reduce((acc, seg) => acc + seg.confidence, 0) / validSegments.length
          );
          // Clarity often mirrors confidence but can be slightly different
          calculatedClarity = Math.round(
            validSegments.reduce((acc, seg) => acc + (seg.confidence || 0), 0) / validSegments.length
          );
        } else {
          // No valid segment scores - estimate from presence of speech
          // If we have transcript text, assume moderate quality (70%)
          const totalWords = parsedResult.transcript.reduce((acc, seg) => 
            acc + seg.original.split(' ').filter(w => w.length > 0).length, 0
          );
          
          if (totalWords > 0) {
            // Default to moderate scores if speech was detected
            calculatedConfidence = 70;
            calculatedClarity = 70;
            console.log('No segment scores found, defaulting to 70% based on detected speech');
          }
        }
      }
      
      // If confidence is missing or invalid - use calculated or default
      if (!confidence || confidence === 0 || confidence < 1 || confidence > 100) {
        if (hasTranscript && calculatedConfidence > 0) {
          parsedResult.metrics.confidenceScore = calculatedConfidence;
          console.log(`Confidence calculated from transcript: ${parsedResult.metrics.confidenceScore}%`);
        } else if (hasTranscript) {
          // Have transcript but no valid scores - use reasonable default
          parsedResult.metrics.confidenceScore = 70;
          console.log(`Confidence set to default 70% (speech detected but no segment scores)`);
        } else {
          // No speech detected - set to 0
          parsedResult.metrics.confidenceScore = 0;
          console.warn(`No speech detected - confidence set to 0%`);
        }
      }
      
      // Same validation for clarity
      if (!clarity || clarity === 0 || clarity < 1 || clarity > 100) {
        if (hasTranscript && calculatedClarity > 0) {
          parsedResult.metrics.clarityScore = calculatedClarity;
          console.log(`Clarity calculated from transcript: ${parsedResult.metrics.clarityScore}%`);
        } else if (hasTranscript) {
          // Have transcript but no valid scores - use reasonable default
          parsedResult.metrics.clarityScore = 70;
          console.log(`Clarity set to default 70% (speech detected but no segment scores)`);
        } else {
          // No speech detected - set to 0
          parsedResult.metrics.clarityScore = 0;
          console.warn(`No speech detected - clarity set to 0%`);
        }
      }
      
      // Validate feedback is present
      if (!parsedResult.feedback || !parsedResult.feedback.summary) {
        console.warn('Missing or invalid feedback from AI - providing defaults');
        parsedResult.feedback = {
          summary: parsedResult.feedback?.summary || "Practice session completed",
          strengths: parsedResult.feedback?.strengths?.length > 0 ? parsedResult.feedback.strengths : [
            "You completed a practice session"
          ],
          improvements: parsedResult.feedback?.improvements?.length > 0 ? parsedResult.feedback.improvements : [
            "Practice speaking more regularly",
            "Focus on clarity and pace"
          ],
          actionItems: parsedResult.feedback?.actionItems?.length > 0 ? parsedResult.feedback.actionItems : [
            "Record yourself daily",
            "Review your sessions for improvement"
          ],
          closingNote: parsedResult.feedback?.closingNote || "Keep practicing to improve your language skills!"
        };
      }
    }

    return parsedResult;

  } catch (error) {
    console.error("Groq Analysis Failed:", error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error("Error details:", errorMessage);
    console.error("Returning fallback analysis data...");
    
    // Return fallback session data instead of throwing
    // This ensures the app doesn't crash and user gets feedback
    return {
      metrics: {
        totalSpeakingTime: "0m 0s",
        actualDuration: "0m 0s",
        speechPace: 0,
        wordsSpoken: 0,
        clarityScore: 0, // No speech - set to 0
        confidenceScore: 0, // No speech - set to 0
        fillerWordCount: 0,
        pauseCount: 0
      },
      transcript: [],
      feedback: {
        summary: `Analysis failed: ${errorMessage.includes('timeout') ? 'Request timed out' : 'Processing error'}`,
        strengths: ["You attempted a practice session"],
        improvements: [
          "Try recording a shorter session (under 3 minutes)",
          "Speak clearly and ensure your microphone is working",
          "Check your internet connection"
        ],
        actionItems: [
          "Test your microphone before recording",
          "Keep sessions under 3 minutes for faster processing",
          "Try recording in a quiet environment"
        ],
        closingNote: errorMessage.includes('timeout') 
          ? "The analysis took too long to complete. Try recording a shorter session (2-3 minutes) for faster results. Your recording was saved but couldn't be analyzed this time."
          : "We encountered an error analyzing your session. This could be due to audio quality or network issues. Please check your microphone and internet connection, then try again with a clear recording."
      }
    };
  }
};

export const analyzeWritingSession = async (
  writtenText: string,
  language: string
): Promise<Partial<SessionData>> => {
  
  try {
    if (!writtenText || writtenText.trim().length === 0) {
      throw new Error("No text provided for analysis");
    }

    // Analyze writing using fast 8B model
    const modelName = 'llama-3.1-8b-instant';
    
    const systemPrompt = `You are a ${language} grammar teacher. Your ONLY job is to fix grammar, spelling, and punctuation mistakes.

STRICT RULES:
1. ONLY mark something as an error if it's grammatically WRONG
2. DO NOT suggest improvements, clarifications, or better ways to say things
3. DO NOT ask for more information or context
4. Work with what's given - correct the grammar based only on what's written
5. If a sentence is grammatically correct, DO NOT include it in errors (even if it could be "better")
6. Explanations: 1 short sentence in ENGLISH explaining the grammar rule
7. Corrections in ${language}

WHAT IS AN ERROR:
✅ Wrong verb conjugation: "I goed" → "I went"
✅ Spelling mistake: "recieve" → "receive" 
✅ Missing word: "I to school" → "I go to school"
✅ Wrong word order: "I happy am" → "I am happy"
✅ Agreement error: "He go" → "He goes"

WHAT IS NOT AN ERROR:
❌ "I am from Salem, Tamil Nadu" - This is CORRECT. Don't ask for more details.
❌ "I like pizza" - This is CORRECT. Don't suggest adding adjectives.
❌ Short sentences - They're fine if grammatically correct.
❌ Simple language - Not an error.
❌ Lack of details - NOT YOUR JOB to ask for more.

SEVERITY:
- minor: Small typos, capitalization
- moderate: Wrong verb forms, missing articles, comma errors
- major: Completely wrong sentence structure, missing words that change meaning

EXPLANATION EXAMPLES:
✅ "Missing article 'the' before noun."
✅ "Wrong verb form - use past tense 'went'."
✅ "Misspelled word."
❌ "You should specify which city..." - NO! Not your job!
❌ "Consider adding more details..." - NO!

Output ONLY valid JSON:
{
  "writingErrors": [
    {
      "errorText": "exact wrong text",
      "correction": "fixed version",
      "explanation": "Brief grammar rule (max 10 words)",
      "severity": "minor" | "moderate" | "major",
      "startIndex": 0,
      "endIndex": 0,
      "category": "Grammar" | "Spelling" | "Punctuation"
    }
  ],
  "correctedText": "Full corrected text",
  "metrics": {
    "wordsSpoken": 100,
    "sentenceCount": 5,
    "grammarScore": 85,
    "vocabularyScore": 80,
    "coherenceScore": 90,
    "totalSpeakingTime": "N/A",
    "actualDuration": "N/A",
    "speechPace": 0,
    "clarityScore": 0,
    "confidenceScore": 0,
    "fillerWordCount": 0,
    "pauseCount": 0
  },
  "feedback": {
    "summary": "Topic summary",
    "strengths": ["Good points"],
    "improvements": ["Grammar areas to practice"],
    "actionItems": ["Practice tips"],
    "closingNote": "Encouraging note"
  }
}`;

    const userPrompt = `Fix ONLY the grammar, spelling, and punctuation errors in this ${language} text.

DO NOT:
- Suggest improvements
- Ask for clarification
- Request more details
- Say something "could be better"

Work with what's given. If it's grammatically correct, don't mark it as an error.

Text:

${writtenText}`;

    const analysisPromise = groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      model: modelName,
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 3000
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Analysis timeout (>30s).")), 30000)
    );

    const completion = await Promise.race([
      analysisPromise,
      timeoutPromise
    ]) as any;

    const content = completion.choices[0]?.message?.content;
    if (!content) throw new Error("No analysis response from AI");

    const parsedResult = JSON.parse(content);
    
    console.log('=== WRITING ANALYSIS DEBUG ===');
    console.log('Parsed Result:', JSON.stringify(parsedResult, null, 2));
    console.log('Grammar Score from AI:', parsedResult.metrics?.grammarScore);
    console.log('Vocabulary Score from AI:', parsedResult.metrics?.vocabularyScore);
    console.log('Coherence Score from AI:', parsedResult.metrics?.coherenceScore);
    console.log('==============================');
    
    // Ensure word and sentence count
    const wordCount = writtenText.trim().split(/\s+/).filter(w => w.length > 0).length;
    const sentenceCount = writtenText.split(/[.!?]+/).filter(s => s.trim().length > 0).length;

    // Fix error positions by finding errorText in original
    const errors = (parsedResult.writingErrors || []).map((error: any, idx: number) => {
      // Find the error text in the original
      const errorText = error.errorText?.trim();
      if (!errorText) return error;
      
      // Search for the error text (case-insensitive to handle minor variations)
      let startIndex = writtenText.indexOf(errorText);
      
      // If not found, try case-insensitive search
      if (startIndex === -1) {
        const lowerText = writtenText.toLowerCase();
        const lowerError = errorText.toLowerCase();
        startIndex = lowerText.indexOf(lowerError);
      }
      
      // If still not found, try to find first few words
      if (startIndex === -1) {
        const firstWords = errorText.split(/\s+/).slice(0, 3).join(' ');
        startIndex = writtenText.indexOf(firstWords);
      }
      
      // Calculate end index
      const endIndex = startIndex !== -1 ? startIndex + errorText.length : 0;
      
      return {
        ...error,
        startIndex: Math.max(0, startIndex),
        endIndex: Math.max(0, endIndex)
      };
    }).filter((error: any) => error.startIndex >= 0 && error.endIndex > error.startIndex);
    
    console.log('=== ERROR POSITIONS CALCULATED ===');
    console.log('Number of errors with valid positions:', errors.length);
    console.log('===================================');
    
    // Calculate scores with fallback logic
    // Calculate grammar score based on errors if AI didn't provide it
    let grammarScore = parsedResult.metrics?.grammarScore;
    if (grammarScore === undefined || grammarScore === null || grammarScore === 0) {
      // Calculate based on errors
      let deductions = 0;
      errors.forEach((error: any) => {
        if (error.severity === 'minor') deductions += 3;
        else if (error.severity === 'moderate') deductions += 7;
        else if (error.severity === 'major') deductions += 15;
      });
      // Penalty based on error density (errors per 100 words)
      const errorDensity = (errors.length / wordCount) * 100;
      if (errorDensity > 20) deductions += 10; // Very error-prone
      else if (errorDensity > 10) deductions += 5; // Quite a few errors
      
      grammarScore = Math.max(0, Math.min(100, 100 - deductions));
    }
    
    // Calculate vocabulary score if not provided
    let vocabularyScore = parsedResult.metrics?.vocabularyScore;
    if (vocabularyScore === undefined || vocabularyScore === null || vocabularyScore === 0) {
      // Base score on word variety and length
      const uniqueWords = new Set(writtenText.toLowerCase().match(/\b\w+\b/g) || []);
      const varietyRatio = uniqueWords.size / wordCount;
      const avgWordLength = writtenText.replace(/[^a-zA-Z]/g, '').length / wordCount;
      
      vocabularyScore = Math.round(
        Math.min(100, 
          (varietyRatio * 60) + // Variety counts for 60%
          (Math.min(avgWordLength / 6, 1) * 30) + // Word complexity for 30%
          10 // Base score for attempting
        )
      );
      vocabularyScore = Math.max(50, vocabularyScore); // Minimum 50 for effort
    }
    
    // Calculate coherence score if not provided
    let coherenceScore = parsedResult.metrics?.coherenceScore;
    if (coherenceScore === undefined || coherenceScore === null || coherenceScore === 0) {
      // Base on sentence structure and length consistency
      const sentences = writtenText.split(/[.!?]+/).filter(s => s.trim().length > 0);
      const avgSentenceLength = wordCount / Math.max(sentenceCount, 1);
      
      // Good sentence length is 15-20 words
      let coherenceBase = 70;
      if (avgSentenceLength >= 10 && avgSentenceLength <= 25) {
        coherenceBase = 85;
      } else if (avgSentenceLength < 5 || avgSentenceLength > 35) {
        coherenceBase = 60;
      }
      
      // Penalize for too many errors which affect coherence
      const coherencePenalty = errors.filter((e: any) => 
        e.category === 'Grammar' || e.category === 'Punctuation'
      ).length * 2;
      
      coherenceScore = Math.max(40, Math.min(100, coherenceBase - coherencePenalty));
    }

    // If correctedText doesn't preserve line breaks, use original formatting
    let correctedText = parsedResult.correctedText || writtenText;
    
    // Verify formatting is preserved (check if line breaks exist in original)
    const originalHasLineBreaks = writtenText.includes('\n');
    const correctedHasLineBreaks = correctedText.includes('\n');
    
    // If original had line breaks but corrected doesn't, try to preserve structure
    if (originalHasLineBreaks && !correctedHasLineBreaks) {
      console.warn('AI removed line breaks - attempting to preserve original structure');
      // Use original text as fallback if AI destroyed formatting
      correctedText = writtenText;
    }

    // Build the session data structure
    const sessionData: Partial<SessionData> = {
      writingErrors: errors,
      correctedText: correctedText,
      metrics: {
        wordsSpoken: wordCount,
        sentenceCount: sentenceCount,
        grammarScore: Math.round(grammarScore),
        vocabularyScore: Math.round(vocabularyScore),
        coherenceScore: Math.round(coherenceScore),
        totalSpeakingTime: "N/A",
        actualDuration: "N/A",
        speechPace: 0,
        clarityScore: 0,
        confidenceScore: 0,
        fillerWordCount: 0,
        pauseCount: 0
      },
      transcript: [], // No transcript for writing
      feedback: parsedResult.feedback || {
        summary: "Writing analysis completed.",
        strengths: [],
        improvements: [],
        actionItems: [],
        closingNote: "Keep practicing!"
      }
    };

    console.log('=== FINAL METRICS ===');
    console.log('Grammar:', sessionData.metrics?.grammarScore);
    console.log('Vocabulary:', sessionData.metrics?.vocabularyScore);
    console.log('Coherence:', sessionData.metrics?.coherenceScore);
    console.log('====================');

    return sessionData;

  } catch (error) {
    console.error("Writing Analysis Failed:", error);
    const wordCount = writtenText?.trim().split(/\s+/).filter(w => w.length > 0).length || 0;
    const sentenceCount = writtenText?.split(/[.!?]+/).filter(s => s.trim().length > 0).length || 0;
    
    // Provide reasonable default scores even on error
    const uniqueWords = new Set(writtenText?.toLowerCase().match(/\b\w+\b/g) || []);
    const varietyRatio = wordCount > 0 ? uniqueWords.size / wordCount : 0;
    const defaultVocabScore = Math.max(50, Math.min(80, Math.round(varietyRatio * 100)));
    
    return {
      writingErrors: [],
      correctedText: writtenText,
      metrics: {
        wordsSpoken: wordCount,
        sentenceCount: sentenceCount,
        grammarScore: 70, // Default reasonable score
        vocabularyScore: defaultVocabScore,
        coherenceScore: 65, // Default reasonable score
        totalSpeakingTime: "N/A",
        actualDuration: "N/A",
        speechPace: 0,
        clarityScore: 0,
        confidenceScore: 0,
        fillerWordCount: 0,
        pauseCount: 0
      },
      transcript: [],
      feedback: {
        summary: "Analysis encountered an error but your writing was submitted.",
        strengths: ["You completed a writing practice session"],
        improvements: ["Try writing more clearly", "Check your grammar"],
        actionItems: ["Practice basic sentence structure"],
        closingNote: "Unable to perform detailed analysis. Please try again for comprehensive feedback."
      }
    };
  }
};
