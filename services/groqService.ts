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
  
  console.log('🎯 === STARTING ANALYSIS ===');
  console.log('Language:', language);
  console.log('MIME type:', mimeType);
  console.log('Audio size:', (audioBase64.length / 1024).toFixed(2), 'KB');
  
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

    // Add timeout wrapper for transcription (3 minutes for better quality)
    const transcriptionPromise = groq.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-large-v3-turbo",
      language: isoLanguage,
      response_format: "verbose_json",
      // Optimized prompt to capture ALL speech including quiet parts
      prompt: `${language} practice session. Transcribe all speech completely, including pauses and transitions. Capture every word spoken.`,
      temperature: 0.2,  // Slightly higher for better handling of unclear audio
      timestamp_granularities: ["segment"]  // Better segmentation
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Transcription timeout (>3min). Your video might be too long or the file size is too large. Try a shorter recording.")), 180000)
    );

    const transcriptionCompletion = await Promise.race([
      transcriptionPromise,
      timeoutPromise
    ]) as any;

    const data = transcriptionCompletion as any;
    if (!data.segments && !data.text) {
      throw new Error("Transcription failed or was empty.");
    }

    console.log(`✅ Transcription complete: ${data.segments?.length || 0} segments captured`);
    console.log(`   Duration: ${data.duration?.toFixed(1) || 'unknown'}s`);
    console.log(`   Language detected: ${data.language || isoLanguage}`);
    console.log(`   Text preview: ${data.text?.substring(0, 100)}...`);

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
    console.log('🤖 === SENDING TO AI FOR ANALYSIS ===');
    console.log('Structured transcript length:', structuredTranscript.length, 'chars');
    
    const modelName = 'llama-3.1-8b-instant';
    
    const systemPrompt = `You are a ${language} speech coach analyzing a practice session. Your job is to READ THE TRANSCRIPT CAREFULLY and provide SPECIFIC feedback about what the person ACTUALLY SAID.

🚨 CRITICAL: READ THE TRANSCRIPT AND SUMMARIZE WHAT THEY TALKED ABOUT! 🚨

SCORING PHILOSOPHY - BE ENCOURAGING:
- This is practice, not a test. Give realistic scores that encourage improvement.
- If someone speaks clearly and completes sentences: 80-90% scores
- Only give low scores (<70%) if speech is genuinely difficult to understand
- Most practice sessions should score 75-90% to encourage continued practice

SCORING GUIDELINES (BE GENEROUS):
Confidence Score:
- 90-100: Very fluent, confident, natural speech with minimal hesitation
- 80-89: Confident and clear with occasional brief pauses
- 70-79: Generally good but some hesitation or uncertainty
- 60-69: Noticeable hesitation but understandable
- Below 60: Very hesitant or fragmented

Clarity Score:
- 90-100: Excellent pronunciation, easy to understand
- 80-89: Clear and understandable with minor accent
- 70-79: Mostly clear but some pronunciation issues
- 60-69: Understandable but needs pronunciation work
- Below 60: Difficult to understand

⚠️ FORBIDDEN - DO NOT WRITE THESE:
❌ "Practice session completed"
❌ "You introduced yourself and shared personal information" (TOO VAGUE!)
❌ "You completed a practice session"
❌ "Practice speaking more regularly"

✅ REQUIRED - READ THE TRANSCRIPT AND BE SPECIFIC:
Summary: Quote or paraphrase what they ACTUALLY said. Examples:
- "You talked about your hometown Salem in Tamil Nadu, your family, and your hobbies like cricket"
- "You described your daily routine, including waking up at 7am and going to work"
- "You shared your opinion about movies and mentioned your favorite actor"
- "You explained how to cook a traditional dish from your culture"

Strengths: Reference ACTUAL words/phrases they used:
- "Good use of the word 'challenging' to describe your work"
- "You used past tense correctly when saying 'I went to school'"
- "Clear pronunciation of difficult words like 'necessary' and 'information'"
- "You spoke ${data.segments?.length || 0} continuous segments without long pauses"

Improvements: Based on ACTUAL ERRORS in the transcript:
- If you see "I goed": "Watch irregular verbs - 'go' becomes 'went' in past tense"
- If you see hesitation: "Try to reduce 'um' and 'uh' - you used them 5 times"
- If speech is slow: "Your pace was 80 WPM - try to speak a bit faster (aim for 120+ WPM)"

Output EXACT JSON:
{
  "transcript": [
    {
      "timestamp": "MM:SS",
      "original": "exact text",
      "corrected": "corrected text in ${language}",
      "confidence": 85,
      "tip": "specific tip for THIS segment"
    }
  ],
  "metrics": {
    "totalSpeakingTime": "Xm Ys",
    "actualDuration": "Xm Ys",
    "speechPace": 120,
    "wordsSpoken": 50,
    "clarityScore": 85,
    "confidenceScore": 88,
    "fillerWordCount": 2,
    "pauseCount": 5
  },
  "feedback": {
    "summary": "SPECIFIC description of topics from transcript (Quote what they said!)",
    "strengths": ["Specific strength with example", "Another real strength", "Third strength"],
    "improvements": ["Real improvement from transcript", "Another specific area"],
    "actionItems": ["Targeted exercise", "Another practice task"],
    "closingNote": "Encouraging paragraph referencing SPECIFIC CONTENT from their speech"
  }
}`;

    const userPrompt = `Analyze this ${language} speech practice session. The person spoke for ${Math.floor(data.duration || 0)} seconds and said ${data.segments?.length || 0} segments.

📋 TRANSCRIPT (Read this carefully and summarize what they talked about):
${structuredTranscript}

YOUR TASK:
1. READ the transcript above - what did they talk about? (family, hobbies, work, daily life, etc.)
2. Write a summary that describes THEIR SPECIFIC TOPICS (not "introduced yourself")
3. Find ACTUAL words and phrases they used well
4. Identify REAL grammar or vocabulary mistakes
5. Give scores of 80-90% if speech is clear and understandable (this is practice, be encouraging!)

IMPORTANT: 
- The "summary" field should describe WHAT TOPICS they discussed based on the transcript
- Quote or reference specific things they said
- Give realistic, encouraging scores (80-90% for decent practice)
- NO generic phrases like "introduced yourself" unless that's literally all they said

Return the complete JSON with personalized analysis.`;

    // Wrap LLM completion in timeout (1 minute for thorough analysis)
    const analysisPromise = groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      model: modelName,
      response_format: { type: "json_object" },
      temperature: 0.5, // Increased for more varied, creative responses
      max_tokens: 3500 // Increased for more detailed feedback
    });

    const analysisTimeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Analysis timeout (>60s). Using simplified analysis.")), 60000)
    );

    const completion = await Promise.race([
      analysisPromise,
      analysisTimeoutPromise
    ]) as any;

    console.log('✅ AI analysis completed');
    
    const content = completion.choices[0]?.message?.content;
    if (!content) {
      console.error('❌ No content in AI response!');
      throw new Error("No analysis response from AI");
    }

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
          : 82 // Default to 82% (encouraging score) if missing or invalid
      }));
      console.log('Ensured all transcript segments have valid confidence scores');
    }
    
    // Calculate metrics from transcript if missing or incomplete
    const hasTranscript = parsedResult.transcript && parsedResult.transcript.length > 0;
    
    // Initialize metrics if missing
    if (!parsedResult.metrics) {
      parsedResult.metrics = {
        totalSpeakingTime: "0m 0s",
        actualDuration: "0m 0s",
        speechPace: 0,
        wordsSpoken: 0,
        clarityScore: 0,
        confidenceScore: 0,
        fillerWordCount: 0,
        pauseCount: 0
      };
    }
    
    // Calculate word count from transcript
    const totalWords = hasTranscript 
      ? parsedResult.transcript.reduce((acc, seg) => 
          acc + seg.original.split(' ').filter(w => w.length > 0).length, 0)
      : 0;
    
    // Calculate speaking time from transcript segments if available
    let calculatedDuration = 0;
    if (hasTranscript && data.duration) {
      calculatedDuration = Math.round(data.duration);
    }
    
    // Calculate speech pace (WPM) if missing
    if (!parsedResult.metrics.speechPace || parsedResult.metrics.speechPace === 0) {
      if (totalWords > 0 && calculatedDuration > 0) {
        const minutes = calculatedDuration / 60;
        parsedResult.metrics.speechPace = Math.round(totalWords / minutes);
        console.log(`Calculated speech pace: ${parsedResult.metrics.speechPace} WPM`);
      }
    }
    
    // Count filler words if missing
    if (!parsedResult.metrics.fillerWordCount || parsedResult.metrics.fillerWordCount === 0) {
      if (hasTranscript) {
        const fillerWords = ['um', 'uh', 'like', 'you know', 'actually', 'basically', 'literally', 'so', 'well', 'hmm', 'ah', 'er'];
        let fillerCount = 0;
        parsedResult.transcript.forEach(seg => {
          const text = seg.original.toLowerCase();
          fillerWords.forEach(filler => {
            const regex = new RegExp(`\\b${filler}\\b`, 'gi');
            const matches = text.match(regex);
            if (matches) fillerCount += matches.length;
          });
        });
        parsedResult.metrics.fillerWordCount = fillerCount;
        console.log(`Calculated filler word count: ${fillerCount}`);
      }
    }
    
    // VALIDATION: Ensure confidence and clarity scores are extracted from transcript
    // If no speech detected, return reasonable minimum instead of 0 for valid attempts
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
          // If we have transcript text, give encouraging scores (this is practice!)
          const totalWords = parsedResult.transcript.reduce((acc, seg) => 
            acc + seg.original.split(' ').filter(w => w.length > 0).length, 0
          );
          
          if (totalWords > 0) {
            // Default to encouraging scores if speech was detected
            // More words = better score (range: 75-85%)
            const wordBasedScore = Math.min(85, 75 + Math.min(totalWords / 20, 10));
            calculatedConfidence = Math.round(wordBasedScore);
            calculatedClarity = Math.round(wordBasedScore);
            console.log(`No segment scores found, defaulting to ${wordBasedScore}% based on ${totalWords} words detected`);
          }
        }
      }
      
      // If confidence is missing or invalid - use calculated or default
      if (!confidence || confidence === 0 || confidence < 1 || confidence > 100) {
        if (hasTranscript && calculatedConfidence > 0) {
          parsedResult.metrics.confidenceScore = calculatedConfidence;
          console.log(`Confidence calculated from transcript: ${parsedResult.metrics.confidenceScore}%`);
        } else if (hasTranscript) {
          // Have transcript but no valid scores - use encouraging default
          parsedResult.metrics.confidenceScore = 80;
          console.log(`Confidence set to default 80% (speech detected but no segment scores)`);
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
          // Have transcript but no valid scores - use encouraging default
          parsedResult.metrics.clarityScore = 80;
          console.log(`Clarity set to default 80% (speech detected but no segment scores)`);
        } else {
          // No speech detected - set to 0
          parsedResult.metrics.clarityScore = 0;
          console.warn(`No speech detected - clarity set to 0%`);
        }
      }
      
      // Validate feedback is present and NOT generic
      const isGenericSummary = !parsedResult.feedback?.summary || 
        parsedResult.feedback.summary.toLowerCase().includes('practice session completed') ||
        parsedResult.feedback.summary.toLowerCase().includes('session analysis') ||
        parsedResult.feedback.summary.toLowerCase().includes('you introduced yourself and shared personal information') ||
        parsedResult.feedback.summary.length < 20;
      
      const isGenericStrengths = !parsedResult.feedback?.strengths || 
        parsedResult.feedback.strengths.length === 0 ||
        parsedResult.feedback.strengths.some(s => 
          s.toLowerCase().includes('you completed a practice session') ||
          s.toLowerCase().includes('attempted') && s.length < 20
        );
      
      if (isGenericSummary || isGenericStrengths) {
        console.warn('⚠️ AI provided generic feedback - creating SPECIFIC summary from transcript');
        
        // Generate better feedback from the transcript
        let betterSummary = "Speech practice session";
        let betterStrengths: string[] = [];
        let betterImprovements: string[] = [];
        let betterActionItems: string[] = [];
        
        if (hasTranscript && parsedResult.transcript.length > 0) {
          // Extract key topics from what they said
          const allText = parsedResult.transcript.map(seg => seg.original).join(' ').toLowerCase();
          const wordCount = totalWords;
          
          // Build a SPECIFIC summary by analyzing the transcript content
          const topics: string[] = [];
          
          // Look for specific topics mentioned
          if (allText.includes('family') || allText.includes('mother') || allText.includes('father') || allText.includes('brother') || allText.includes('sister')) {
            topics.push('family');
          }
          if (allText.includes('work') || allText.includes('job') || allText.includes('office') || allText.includes('career')) {
            topics.push('work/career');
          }
          if (allText.includes('school') || allText.includes('study') || allText.includes('student') || allText.includes('learn')) {
            topics.push('education');
          }
          if (allText.includes('hobby') || allText.includes('hobbies') || allText.includes('cricket') || allText.includes('music') || allText.includes('sport')) {
            topics.push('hobbies');
          }
          if (allText.includes('home') || allText.includes('hometown') || allText.includes('city') || allText.includes('village')) {
            topics.push('hometown/location');
          }
          if (allText.includes('food') || allText.includes('eat') || allText.includes('cook') || allText.includes('restaurant')) {
            topics.push('food');
          }
          if (allText.includes('travel') || allText.includes('trip') || allText.includes('visit')) {
            topics.push('travel');
          }
          if (allText.includes('movie') || allText.includes('film') || allText.includes('watch')) {
            topics.push('entertainment');
          }
          
          // Create specific summary
          if (topics.length > 0) {
            betterSummary = `You discussed ${topics.join(', ')}`;
            // Add a snippet from the actual transcript to make it more specific
            const firstSegment = parsedResult.transcript[0].original;
            if (firstSegment.length > 15) {
              const preview = firstSegment.length > 60 ? firstSegment.substring(0, 60) + '...' : firstSegment;
              betterSummary += `. You mentioned: "${preview}"`;
            }
          } else {
            // Use first segment as summary if no topics detected
            const firstSegment = parsedResult.transcript[0].original;
            if (firstSegment.length > 15) {
              const preview = firstSegment.length > 80 ? firstSegment.substring(0, 80) + '...' : firstSegment;
              betterSummary = `You talked about: "${preview}"`;
            } else {
              betterSummary = `You practiced speaking in ${language}`;
            }
          }
          
          // Generate specific strengths
          if (totalWords > 50) {
            betterStrengths.push(`Good effort - you spoke ${totalWords} words during this session`);
          }
          if (parsedResult.metrics.confidenceScore && parsedResult.metrics.confidenceScore > 70) {
            betterStrengths.push("You spoke with decent confidence and flow");
          }
          if (parsedResult.transcript.length > 3) {
            betterStrengths.push(`You maintained continuous speech across ${parsedResult.transcript.length} segments`);
          }
          
          // Generate specific improvements
          if (parsedResult.metrics.confidenceScore && parsedResult.metrics.confidenceScore < 70) {
            betterImprovements.push("Work on speaking more fluently with fewer hesitations");
          }
          if (parsedResult.metrics.speechPace && parsedResult.metrics.speechPace < 100) {
            betterImprovements.push("Try to increase your speaking pace to sound more natural");
          } else if (parsedResult.metrics.speechPace && parsedResult.metrics.speechPace > 180) {
            betterImprovements.push("Slow down a bit - speaking too fast can reduce clarity");
          }
          if (parsedResult.metrics.fillerWordCount && parsedResult.metrics.fillerWordCount > 5) {
            betterImprovements.push(`Reduce filler words (found ${parsedResult.metrics.fillerWordCount} instances of 'um', 'uh', etc.)`);
          }
          
          // Generate action items
          betterActionItems.push(`Practice speaking ${language} for 5-10 minutes daily`);
          betterActionItems.push("Record yourself and listen back to identify areas to improve");
          if (totalWords < 100) {
            betterActionItems.push("Try to speak for longer periods to build stamina");
          }
        }
        
        // Use enhanced feedback if we have any, otherwise use minimal defaults
        parsedResult.feedback = {
          summary: betterSummary,
          strengths: betterStrengths.length > 0 ? betterStrengths : [
            `You practiced speaking in ${language}`,
            `You completed a ${Math.floor(calculatedDuration / 60)} minute session`
          ],
          improvements: betterImprovements.length > 0 ? betterImprovements : [
            "Speak more regularly to build confidence",
            "Focus on pronunciation and natural pace"
          ],
          actionItems: betterActionItems.length > 0 ? betterActionItems : [
            "Practice daily for 5-10 minutes",
            "Try describing different topics each time"
          ],
          closingNote: `Great job completing this ${language} practice session! ${
            totalWords > 50 ? `You spoke ${totalWords} words, which shows good effort. ` : ''
          }Keep practicing regularly and you'll see steady improvement. Each session helps build your confidence and fluency!`
        };
        
        console.log('✅ Enhanced feedback generated from transcript analysis');
      }
      
      // Final validation: Ensure ALL required metrics fields exist with valid values
      if (!parsedResult.metrics.wordsSpoken || parsedResult.metrics.wordsSpoken === 0) {
        parsedResult.metrics.wordsSpoken = totalWords;
      }
      if (!parsedResult.metrics.pauseCount || parsedResult.metrics.pauseCount === 0) {
        parsedResult.metrics.pauseCount = parsedResult.transcript?.length || 0;
      }
      if (!parsedResult.metrics.totalSpeakingTime) {
        const duration = calculatedDuration || 0;
        const mins = Math.floor(duration / 60);
        const secs = duration % 60;
        parsedResult.metrics.totalSpeakingTime = `${mins}m ${secs}s`;
      }
      if (!parsedResult.metrics.actualDuration) {
        parsedResult.metrics.actualDuration = parsedResult.metrics.totalSpeakingTime;
      }
      
      console.log('=== FINAL VALIDATED METRICS ===');
      console.log(JSON.stringify(parsedResult.metrics, null, 2));
      console.log('===============================');
      
      // Final check: Ensure feedback object exists (in case AI didn't provide one at all)
      if (!parsedResult.feedback) {
        console.warn('⚠️ No feedback object from AI - creating default feedback');
        parsedResult.feedback = {
          summary: `You practiced speaking in ${language}`,
          strengths: [
            `You completed a practice session`,
            `You spoke ${totalWords} words`
          ],
          improvements: [
            "Practice more regularly to build confidence",
            "Focus on speaking more fluently"
          ],
          actionItems: [
            "Practice daily for 5-10 minutes",
            "Try recording yourself regularly"
          ],
          closingNote: `Keep practicing ${language} regularly and you'll continue to improve!`
        };
      }
    }

    console.log('✅✅✅ ANALYSIS COMPLETE - RETURNING RESULT ✅✅✅');
    console.log('Transcript segments:', parsedResult.transcript?.length || 0);
    console.log('Has feedback:', !!parsedResult.feedback);
    console.log('Has metrics:', !!parsedResult.metrics);
    
    return parsedResult;

  } catch (error) {
    console.error("❌❌❌ Groq Analysis Failed ❌❌❌");
    console.error("Error:", error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error("Error details:", errorMessage);
    console.error("Stack trace:", error instanceof Error ? error.stack : 'N/A');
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
