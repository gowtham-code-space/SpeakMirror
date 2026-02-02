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
    // Step 1: Transcribe Audio using Groq Whisper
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

    const transcriptionCompletion = await groq.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-large-v3",
      language: isoLanguage,
      response_format: "verbose_json",
      prompt: `The following is a conversational speech in ${language}. Transcribe it exactly in the ${language} script. Preserve punctuation and sentence boundaries. Do not translate.`,
      temperature: 0
    });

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

    // Step 2: Analyze Transcript using Llama 3.3
    const modelName = 'llama-3.3-70b-versatile';
    
    const systemPrompt = `You are an expert Speech Coach and AI Transcriber.
    Target Language: ${language}
    
    CRITICAL INSTRUCTION:
    The input transcript is a single-speaker user session. Treat all lines as the user's speech.
    
    Tasks:
    1. Extract and Analyze ONLY the user's speech.
    2. Summary: Provide a neutral, objective summary of the TOPIC discussed in the session.
    3. Calculate scores (confidence, clarity) specifically for the User's performance.
    4. Count filler words used by the User.
    5. Provide grammatical corrections for the User's sentences.
    6. Detailed Feedback: Use the 'closingNote' field to provide a detailed, comprehensive feedback paragraph on the User's performance.
    
    Output strictly valid JSON matching this structure:
    {
      "transcript": [
        {
          "timestamp": "MM:SS (Start time)",
          "original": "sentence text",
          "corrected": "corrected text",
          "confidence": 0-100, // integer
          "tip": "coaching tip"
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

    const completion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      model: modelName,
      response_format: { type: "json_object" },
      temperature: 0.5,
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) throw new Error("No analysis response from AI");

    return JSON.parse(content) as Partial<SessionData>;

  } catch (error) {
    console.error("Groq Analysis Failed:", error);
    throw error;
  }
};
