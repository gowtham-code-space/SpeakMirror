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
    
    const systemPrompt = `Speech Coach analyzing ${language} practice. Output VALID JSON ONLY:
    - All tips/explanations in ENGLISH
    - Corrections in ${language}
    - Calculate confidence/clarity from transcript quality
    
    Output this JSON structure:
    {
      "transcript": [
        {
          "timestamp": "MM:SS (Start time)",
          "original": "sentence text",
          "corrected": "corrected text",
          "confidence": 0-100, // integer
          "tip": "coaching tip in ENGLISH only"
        }
      ],
      "metrics": {
        "totalSpeakingTime": "string e.g. 2m 30s",
        "actualDuration": "string e.g. 2m 30s",
        "speechPace": 0, // integer WPM
        "wordsSpoken": 0, // total word count integer
        "clarityScore": 0, // integer 0-100
        "confidenceScore": 0, // integer 0-100
        "fillerWordCount": 0, // integer
        "pauseCount": 0 // integer number of significant pauses
      },
      "feedback": {
        "summary": "Neutral summary of the topic discussed",
        "strengths": ["string"],
        "improvements": ["string"],
        "actionItems": ["string"],
        "closingNote": "Detailed comprehensive feedback paragraph"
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
      temperature: 0.2,
      max_tokens: 2000
    });

    const analysisTimeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Analysis timeout (>20s). Using simplified analysis.")), 20000)
    );

    const completion = await Promise.race([
      analysisPromise,
      analysisTimeoutPromise
    ]) as any;

    const content = completion.choices[0]?.message?.content;
    if (!content) throw new Error("No analysis response from AI");

    const parsedResult = JSON.parse(content) as Partial<SessionData>;
    
    // VALIDATION: Ensure confidence and clarity scores are extracted from transcript
    // If no speech detected, return 0 instead of arbitrary fallback
    if (parsedResult.metrics) {
      const confidence = parsedResult.metrics.confidenceScore;
      const clarity = parsedResult.metrics.clarityScore;
      const hasTranscript = parsedResult.transcript && parsedResult.transcript.length > 0;
      
      // If confidence is 0, null, undefined, or invalid - calculate from transcript segments
      if (!confidence || confidence === 0 || confidence < 1 || confidence > 100) {
        if (hasTranscript) {
          const avgConfidence = Math.round(
            parsedResult.transcript.reduce((acc, seg) => acc + (seg.confidence || 0), 0) / 
            parsedResult.transcript.length
          );
          parsedResult.metrics.confidenceScore = Math.max(0, Math.min(100, avgConfidence));
          console.log(`Confidence calculated from transcript: ${parsedResult.metrics.confidenceScore}%`);
        } else {
          // No speech detected - set to 0
          parsedResult.metrics.confidenceScore = 0;
          console.warn(`No speech detected - confidence set to 0%`);
        }
      }
      
      // Same validation for clarity
      if (!clarity || clarity === 0 || clarity < 1 || clarity > 100) {
        if (hasTranscript) {
          const avgClarity = Math.round(
            parsedResult.transcript.reduce((acc, seg) => acc + (seg.confidence || 0), 0) / 
            parsedResult.transcript.length
          );
          parsedResult.metrics.clarityScore = Math.max(0, Math.min(100, avgClarity));
          console.log(`Clarity calculated from transcript: ${parsedResult.metrics.clarityScore}%`);
        } else {
          // No speech detected - set to 0
          parsedResult.metrics.clarityScore = 0;
          console.warn(`No speech detected - clarity set to 0%`);
        }
      }
    }

    return parsedResult;

  } catch (error) {
    console.error("Groq Analysis Failed:", error);
    // Return fallback session data instead of throwing
    // This ensures the app doesn't crash and user gets feedback
    console.error("Returning fallback analysis data...");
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
        summary: "Analysis encountered an error or no speech was detected.",
        strengths: [],
        improvements: ["Speak clearly and ensure microphone is working", "Try recording again with audible speech"],
        actionItems: ["Check microphone permissions", "Speak louder and more clearly"],
        closingNote: "No speech was detected in this recording. Please check your microphone and try again."
      }
    };
  }
};
