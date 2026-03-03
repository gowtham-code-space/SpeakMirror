import Groq from "groq-sdk";
import { SessionData, WordBuckets } from "../types";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

// ─── Groq client ──────────────────────────────────────────────────────────────
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || process.env.API_KEY,
  dangerouslyAllowBrowser: true,
});

// ─── FFmpeg singleton ─────────────────────────────────────────────────────────
let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoaded = false;

const loadFFmpeg = async (): Promise<FFmpeg> => {
  if (ffmpegInstance && ffmpegLoaded) return ffmpegInstance;
  const ffmpeg = new FFmpeg();
  const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";
  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
  });
  ffmpegInstance = ffmpeg;
  ffmpegLoaded = true;
  return ffmpeg;
};

// ─── Public helpers ───────────────────────────────────────────────────────────
export const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

const base64ToFile = (
  base64: string,
  filename: string,
  mimeType: string
): File => {
  const bytes = atob(base64);
  const arr: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += 512) {
    const slice = bytes.slice(i, i + 512);
    arr.push(
      new Uint8Array(Array.from(slice).map((c) => c.charCodeAt(0)))
    );
  }
  return new File([new Blob(arr, { type: mimeType })], filename, {
    type: mimeType,
  });
};

// ─── Types ────────────────────────────────────────────────────────────────────
interface RawSegment {
  start: number; // absolute seconds
  end: number;
  text: string;
}

interface TranscriptEntry {
  timestamp: string;
  original: string;
  corrected: string;
  confidence: number;
  tip: string;
}

// ─── Utilities ────────────────────────────────────────────────────────────────
const fmt = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(
    Math.floor(s % 60)
  ).padStart(2, "0")}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── Liberal score booster (REMOVED for fair grading) ─────────────────────────
const liberalScore = (raw: number): number => {
  return Math.max(0, Math.min(100, raw));
};


// ─────────────────────────────────────────────────────────────────────────────
// STEP 1 — Split audio blob into 5-minute MP3 chunks using FFmpeg
// 5 min @ 128kbps stereo ≈ 4.8 MB — comfortably under Whisper's 25 MB limit
// ─────────────────────────────────────────────────────────────────────────────
const CHUNK_DURATION_SEC = 300; // 5 minutes

interface AudioChunk {
  blob: Blob;
  startOffset: number;
  index: number;
}

const splitAudioIntoChunks = async (
  audioBlob: Blob,
  onProgress?: (msg: string) => void
): Promise<AudioChunk[]> => {
  const ffmpeg = await loadFFmpeg();

  const ext =
    audioBlob.type.includes("mpeg") || audioBlob.type.includes("mp3")
      ? "mp3"
      : "webm";
  const inputName = `full_audio.${ext}`;

  onProgress?.("Preparing audio for chunking…");
  await ffmpeg.writeFile(inputName, await fetchFile(audioBlob));

  onProgress?.("Splitting audio into 5-minute chunks…");

  // FFmpeg segment muxer — produces chunk_000.mp3, chunk_001.mp3, …
  // Ensure we transcode to MP3 (-acodec libmp3lame) to avoid container mismatch issues
  await ffmpeg.exec([
    "-i", inputName,
    "-f", "segment",
    "-segment_time", String(CHUNK_DURATION_SEC),
    "-acodec", "libmp3lame",
    "-reset_timestamps", "1",
    "chunk_%03d.mp3",
  ]);

  await ffmpeg.deleteFile(inputName);

  const chunks: AudioChunk[] = [];
  let idx = 0;

  while (true) {
    const name = `chunk_${String(idx).padStart(3, "0")}.mp3`;
    try {
      const data = await ffmpeg.readFile(name);
      const blob = new Blob(
        [typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data)],
        { type: "audio/mpeg" }
      );
      if (blob.size > 1000) {
        chunks.push({ blob, startOffset: idx * CHUNK_DURATION_SEC, index: idx });
        console.log(
          `  Chunk ${idx}: offset=${idx * CHUNK_DURATION_SEC}s  size=${(blob.size / 1024 / 1024).toFixed(2)}MB`
        );
      }
      await ffmpeg.deleteFile(name);
      idx++;
    } catch {
      break; // no more chunks
    }
  }

  if (chunks.length === 0) {
    throw new Error("Audio splitting produced no output. The file may be corrupted.");
  }

  onProgress?.(`Split into ${chunks.length} chunk(s)`);
  console.log(`✅ Audio split into ${chunks.length} chunk(s)`);
  return chunks;
};

// ─────────────────────────────────────────────────────────────────────────────
// STEP 2 — Whisper transcription for one chunk (with retry)
// ─────────────────────────────────────────────────────────────────────────────
const transcribeChunk = async (
  chunk: AudioChunk,
  isoLanguage: string,
  language: string,
  retries = 2
): Promise<RawSegment[]> => {
  const base64 = await blobToBase64(chunk.blob);
  const file = base64ToFile(base64, `chunk_${chunk.index}.mp3`, "audio/mpeg");

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const result = await groq.audio.transcriptions.create({
        file,
        model: "whisper-large-v3",
        language: isoLanguage,
        response_format: "verbose_json",
        temperature: 0.0,
        timestamp_granularities: ["segment"],
      }) as any;

      // Filter out any prompt-leak artifacts Whisper occasionally injects
      const PROMPT_LEAK = ["transcribe every word", "speech. transcribe"];
      const rawSegs: any[] = (result.segments ?? []).filter((s: any) => {
        const t = (s.text ?? "").trim().toLowerCase();
        return t.length > 0 && !PROMPT_LEAK.some((p) => t.includes(p));
      });

      const segments: RawSegment[] = rawSegs.map((s: any) => ({
        start: s.start + chunk.startOffset,
        end: s.end + chunk.startOffset,
        text: s.text.trim(),
      }));

      // Fallback when Whisper returns text but no segments
      if (segments.length === 0 && result.text?.trim()) {
        segments.push({
          start: chunk.startOffset,
          end: chunk.startOffset + CHUNK_DURATION_SEC,
          text: result.text.trim(),
        });
      }

      console.log(`  ✅ Chunk ${chunk.index}: ${segments.length} segments`);
      return segments;
    } catch (err: any) {
      const isRate = err?.status === 429 || String(err?.message).includes("rate");
      if (attempt < retries) {
        await sleep(isRate ? 8000 : 2000);
      } else {
        console.error(`  ❌ Chunk ${chunk.index} failed:`, err?.message);
        return []; // Don't abort — other chunks still contribute
      }
    }
  }
  return [];
};

// ─────────────────────────────────────────────────────────────────────────────
// STEP 3 — Transcribe all chunks (3 in parallel, rate-limit safe)
// ─────────────────────────────────────────────────────────────────────────────
const WHISPER_CONCURRENCY = 3;

const transcribeAllChunks = async (
  chunks: AudioChunk[],
  isoLanguage: string,
  language: string,
  onProgress?: (msg: string, pct: number) => void
): Promise<RawSegment[]> => {
  const results: RawSegment[][] = new Array(chunks.length).fill(null);
  let completed = 0;

  for (let i = 0; i < chunks.length; i += WHISPER_CONCURRENCY) {
    const window = chunks.slice(i, i + WHISPER_CONCURRENCY);
    const pct = 20 + (completed / chunks.length) * 40;
    onProgress?.(
      `Transcribing chunks ${i + 1}–${Math.min(i + WHISPER_CONCURRENCY, chunks.length)} of ${chunks.length}…`,
      pct
    );

    const windowResults = await Promise.all(
      window.map((c) => transcribeChunk(c, isoLanguage, language))
    );

    windowResults.forEach((segs, j) => {
      results[i + j] = segs;
      completed++;
    });

    if (i + WHISPER_CONCURRENCY < chunks.length) await sleep(500);
  }

  const all = results.flat().filter((s) => s.text.length > 0);
  console.log(`✅ Total raw segments after transcription: ${all.length}`);
  return all;
};

// ─────────────────────────────────────────────────────────────────────────────
// STEP 4 — LLM analysis in batches of 25 segments
//   Sequential with small delays to respect Groq rate limits
// ─────────────────────────────────────────────────────────────────────────────
const SEGMENTS_PER_LLM_BATCH = 25;
const LLM_BATCH_DELAY_MS = 400;

const analyseBatch = async (
  segments: RawSegment[],
  language: string,
  batchIndex: number,
  totalBatches: number
): Promise<TranscriptEntry[]> => {
  const transcriptText = segments
    .map((s) => `[${fmt(s.start)}] ${s.text}`)
    .join("\n");

  const systemPrompt = `You are an encouraging ${language} speech coach. Return ONLY a JSON array — no wrapper object, no markdown fences.

Each element must be:
{ "timestamp":"MM:SS", "original":"...", "corrected":"...", "confidence":90, "tip":"..." }

Scoring rules — be GENEROUS and ENCOURAGING:
- confidence is an integer 0-100 representing how clearly and fluently the speaker spoke
- Most everyday speech should score 80-92. Reserve scores below 65 only for genuinely difficult or unclear audio.
- 88-100: Clear, fluent, natural speech
- 75-87: Good speech with minor hesitations
- 65-74: Noticeable hesitations or unclear words
- Below 65: Only for genuinely hard-to-understand speech — use rarely
- When in doubt, score HIGHER. An encouraging coach rewards effort.
- corrected: grammatically correct ${language} version (keep it close to original if it's already good)
- tip: one short specific coaching tip, or "" if the speech was good
- timestamp: start time in MM:SS from the input
- Include EVERY segment from the input — never skip or merge any.`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const completion = await groq.chat.completions.create({
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Batch ${batchIndex + 1} of ${totalBatches}. Return ALL ${segments.length} segments as a JSON array:\n\n${transcriptText}`,
          },
        ],
        model: "llama-3.3-70b-versatile",
        temperature: 0.3,
        max_tokens: 8000,
      });

      const raw = (completion.choices[0]?.message?.content || "[]")
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

      const parsed = JSON.parse(raw);
      const arr: any[] = Array.isArray(parsed) ? parsed : parsed.transcript ?? [];

      // Map positionally so every input segment has an output
      return segments.map((seg, i) => {
        const e = arr[i] || {};
        const rawConf =
          typeof e.confidence === "number" && e.confidence > 0
            ? e.confidence
            : 90;
        return {
          timestamp: e.timestamp || fmt(seg.start),
          original: e.original || seg.text,
          corrected: e.corrected || seg.text,
          confidence: liberalScore(rawConf),
          tip: e.tip || "",
        };
      });
    } catch (err: any) {
      const isRate = err?.status === 429 || String(err?.message).includes("rate");
      if (attempt < 2) {
        await sleep(isRate ? 12000 : 2000);
      } else {
        console.error(`LLM batch ${batchIndex + 1} failed:`, err?.message);
        // Fallback — return raw so nothing is lost
        return segments.map((s) => ({
          timestamp: fmt(s.start),
          original: s.text,
          corrected: s.text,
          confidence: 86,
          tip: "",
        }));
      }
    }
  }
  return [];
};

const analyseAllBatches = async (
  rawSegments: RawSegment[],
  language: string,
  onProgress?: (msg: string, pct: number) => void
): Promise<TranscriptEntry[]> => {
  const batches: RawSegment[][] = [];
  for (let i = 0; i < rawSegments.length; i += SEGMENTS_PER_LLM_BATCH) {
    batches.push(rawSegments.slice(i, i + SEGMENTS_PER_LLM_BATCH));
  }

  console.log(`🤖 LLM: ${rawSegments.length} segments → ${batches.length} batch(es)`);
  const entries: TranscriptEntry[] = [];

  for (let i = 0; i < batches.length; i++) {
    onProgress?.(
      `Analysing language batch ${i + 1} of ${batches.length}…`,
      65 + (i / batches.length) * 25
    );
    const result = await analyseBatch(batches[i], language, i, batches.length);
    entries.push(...result);
    if (i < batches.length - 1) await sleep(LLM_BATCH_DELAY_MS);
  }

  // Safety net: pad any missing entries with raw segments
  if (entries.length < rawSegments.length) {
    console.warn(
      `⚠️ LLM returned ${entries.length}/${rawSegments.length} entries — padding missing`
    );
    for (let i = entries.length; i < rawSegments.length; i++) {
      entries.push({
        timestamp: fmt(rawSegments[i].start),
        original: rawSegments[i].text,
        corrected: rawSegments[i].text,
        confidence: 86,
        tip: "",
      });
    }
  }

  return entries;
};

// ─────────────────────────────────────────────────────────────────────────────
// STEP 5 — Overall session feedback (uses a representative sample)
// ─────────────────────────────────────────────────────────────────────────────
const generateFeedback = async (
  rawSegments: RawSegment[],
  language: string
): Promise<{
  summary: string;
  strengths: string[];
  improvements: string[];
  actionItems: string[];
  closingNote: string;
}> => {
  const total = rawSegments.length;
  const durationSec = rawSegments[total - 1]?.end ?? 0;
  const wordCount = rawSegments.reduce(
    (a, s) => a + s.text.split(/\s+/).filter(Boolean).length,
    0
  );

  // Use full transcript for analysis (Llama 3.3 70b has large context)
  const fullText = rawSegments.map((s) => s.text).join(" ");

  const systemPrompt = `You are an encouraging ${language} speech coach. Return ONLY a JSON object.

{
  "summary": "2–3 sentences specifically describing what the speaker talked about — quote real content from the transcript",
  "strengths": ["specific strength with an example", "another real strength", "third strength"],
  "improvements": ["specific area from actual speech patterns", "another real improvement"],
  "actionItems": ["concrete exercise", "another actionable task"],
  "closingNote": "encouraging 2–3 sentences referencing specific content from their speech",
  "wordBuckets": {
    "positive": [{"word": "example", "count": 2}],
    "negative": [{"word": "bad", "count": 1}],
    "technical": [{"word": "algorithm", "count": 3}],
    "emotional": [{"word": "happy", "count": 1}],
    "action": [{"word": "run", "count": 4}],
    "fillers": [{"word": "um", "count": 10}],
    "power": [{"word": "innovate", "count": 2}]
  }
}

Analyze the entire text. Group words into these buckets:
- Positive words
- Negative words
- Technical words
- Emotional words
- Action verbs
- Filler words (um, like, actually)
- Power words (achieve, transform, innovate)

For each word found, provide the "word" and its "count" in the text.
Never use generic phrases like "you completed a practice session".`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const completion = await groq.chat.completions.create({
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Session stats: ${wordCount} words, ~${Math.round(durationSec / 60)} minutes, ${total} segments.\n\nTranscript:\n${fullText}`,
          },
        ],
        model: "llama-3.3-70b-versatile",
        response_format: { type: "json_object" },
        temperature: 0.5,
        max_tokens: 4000,
      });

      const p = JSON.parse(completion.choices[0]?.message?.content || "{}");
      return {
        summary:
          p.summary ||
          `You practised ${language} for ${Math.round(durationSec / 60)} minutes.`,
        strengths: Array.isArray(p.strengths)
          ? p.strengths
          : ["Good effort completing the session"],
        improvements: Array.isArray(p.improvements)
          ? p.improvements
          : ["Keep practising regularly"],
        actionItems: Array.isArray(p.actionItems)
          ? p.actionItems
          : ["Record yourself daily for 5 minutes"],
        closingNote:
          p.closingNote || `Great job practising ${language}! Keep going.`,
        wordBuckets: p.wordBuckets
      };
    } catch (err: any) {
      if (attempt < 2)
        await sleep(err?.status === 429 ? 10000 : 2000);
    }
  }

  return {
    summary: `You practised ${language} for approximately ${Math.round(durationSec / 60)} minutes.`,
    strengths: [
      "You completed a full practice session",
      `You spoke ${wordCount} words`,
    ],
    improvements: ["Keep practising to build fluency"],
    actionItems: ["Record yourself daily", "Focus on reducing filler words"],
    closingNote: `Great effort on this ${Math.round(durationSec / 60)}-minute session! Consistent practice is the key to fluency.`,
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN EXPORT — analyzeAudioSession
// Works for any length from 30 seconds to 30+ minutes
// ─────────────────────────────────────────────────────────────────────────────
export const analyzeAudioSession = async (
  audioBase64: string,
  language: string,
  mimeType: string = "audio/webm",
  onProgress?: (step: string, pct: number) => void
): Promise<Partial<SessionData>> => {
  console.log("🎯 === STARTING ANALYSIS ===");
  console.log("Language:", language, "| MIME:", mimeType);

  const audioSizeMB = audioBase64.length / 1024 / 1024;
  console.log("Audio base64 size:", audioSizeMB.toFixed(2), "MB");

  const languageMap: Record<string, string> = {
    English: "en",
    Tamil: "ta",
    Spanish: "es",
    French: "fr",
    Mandarin: "zh",
    German: "de",
  };
  const isoLanguage = languageMap[language] || "en";

  try {
    // Convert base64 → Blob for FFmpeg
    onProgress?.("Preparing audio…", 5);
    const audioFile = base64ToFile(audioBase64, `audio_full.${
      mimeType.includes("mp3") || mimeType.includes("mpeg") ? "mp3" : "webm"
    }`, mimeType);
    const audioBlob = new Blob([audioFile], { type: mimeType });

    // Split into 5-min chunks
    onProgress?.("Splitting audio into chunks…", 10);
    const chunks = await splitAudioIntoChunks(audioBlob, (msg) =>
      onProgress?.(msg, 15)
    );

    // Transcribe all chunks in parallel windows
    onProgress?.("Transcribing speech…", 20);
    const rawSegments = await transcribeAllChunks(
      chunks,
      isoLanguage,
      language,
      onProgress
    );

    if (rawSegments.length === 0) {
      throw new Error("No speech detected. Please check your audio and try again.");
    }

    console.log(`📝 ${rawSegments.length} total segments | ${fmt(rawSegments[0].start)} → ${fmt(rawSegments[rawSegments.length - 1].end)}`);

    // LLM analysis — sequential batches with rate-limit protection
    onProgress?.("Analysing speech quality…", 65);
    const transcriptEntries = await analyseAllBatches(
      rawSegments,
      language,
      onProgress
    );

    // Feedback
    onProgress?.("Generating personalised feedback…", 91);
    const feedbackRes = await generateFeedback(rawSegments, language);
    const { wordBuckets, ...feedback } = feedbackRes; // Destructure wordBuckets

    // Metrics — apply liberalScore to the final displayed scores
    const totalWords = transcriptEntries.reduce(
      (a, s) => a + s.original.split(/\s+/).filter(Boolean).length,
      0
    );
    const durationSec = rawSegments[rawSegments.length - 1]?.end ?? 0;
    const speechPace =
      durationSec > 0 ? Math.round((totalWords / durationSec) * 60) : 0;

    // Average of already-boosted per-segment confidence scores
    const avgConfidence =
      transcriptEntries.length > 0
        ? Math.round(
            transcriptEntries.reduce((a, s) => a + s.confidence, 0) /
              transcriptEntries.length
          )
        : 90;

    // Apply one final liberal pass to the session-level scores
    const finalConfidence = liberalScore(avgConfidence);
    const finalClarity = liberalScore(avgConfidence);

    const fillerWords = [
      "um", "uh", "like", "you know", "actually",
      "basically", "hmm", "ah", "er", "so", "well",
    ];
    let fillerCount = 0;
    transcriptEntries.forEach((s) => {
      const t = s.original.toLowerCase();
      fillerWords.forEach((fw) => {
        const m = t.match(new RegExp(`\\b${fw}\\b`, "gi"));
        if (m) fillerCount += m.length;
      });
    });

    const mins = Math.floor(durationSec / 60);
    const secs = Math.floor(durationSec % 60);
    const durationStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

    onProgress?.("Done!", 100);

    console.log("✅✅✅ COMPLETE ✅✅✅");
    console.log(`   ${transcriptEntries.length} segments | ${totalWords} words | ${speechPace} WPM | ${durationStr}`);
    console.log(`   Confidence: ${avgConfidence} → ${finalConfidence} (after liberal boost)`);

    return {
      transcript: transcriptEntries,
      metrics: {
        totalSpeakingTime: durationStr,
        actualDuration: durationStr,
        speechPace,
        wordsSpoken: totalWords,
        clarityScore: finalClarity,
        confidenceScore: finalConfidence,
        fillerWordCount: fillerCount,
        pauseCount: rawSegments.length,
      },
      feedback,
      wordBuckets,
    };
  } catch (error: any) {
    console.error("❌ Analysis failed:", error);
    const msg = error?.message || "Unknown error";
    return {
      metrics: {
        totalSpeakingTime: "0m 0s",
        actualDuration: "0m 0s",
        speechPace: 0,
        wordsSpoken: 0,
        clarityScore: 0,
        confidenceScore: 0,
        fillerWordCount: 0,
        pauseCount: 0,
      },
      transcript: [],
      feedback: {
        summary: `Analysis failed: ${
          msg.includes("timeout") ? "Request timed out" : msg.slice(0, 80)
        }`,
        strengths: ["You attempted a practice session"],
        improvements: [
          "Check your internet connection",
          "Try a shorter recording if the issue persists",
        ],
        actionItems: [
          "Test your microphone",
          "Keep sessions under 30 minutes",
        ],
        closingNote: msg.includes("timeout")
          ? "The analysis timed out. Check your connection and try again."
          : "We hit an error during processing. Please try again.",
      },
    };
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Writing session analysis (unchanged)
// ─────────────────────────────────────────────────────────────────────────────
export const analyzeWritingSession = async (
  writtenText: string,
  language: string
): Promise<Partial<SessionData>> => {
  try {
    if (!writtenText?.trim()) throw new Error("No text provided");

    const completion = await Promise.race([
      groq.chat.completions.create({
        messages: [
          {
            role: "system",
            content: `You are a ${language} grammar teacher. Fix ONLY grammar, spelling, and punctuation mistakes. Do NOT suggest style improvements or ask for more context. Work with exactly what's given.

Output ONLY valid JSON:
{
  "writingErrors": [{ "errorText":"...", "correction":"...", "explanation":"Brief rule (max 10 words)", "severity":"minor"|"moderate"|"major", "startIndex":0, "endIndex":0, "category":"Grammar"|"Spelling"|"Punctuation" }],
  "correctedText": "...",
  "metrics": { "wordsSpoken":0, "sentenceCount":0, "grammarScore":85, "vocabularyScore":80, "coherenceScore":90, "totalSpeakingTime":"N/A", "actualDuration":"N/A", "speechPace":0, "clarityScore":0, "confidenceScore":0, "fillerWordCount":0, "pauseCount":0 },
  "feedback": { "summary":"...", "strengths":[], "improvements":[], "actionItems":[], "closingNote":"..." },
  "wordBuckets": { "positive": [{"word":"good","count":1}], "negative": [], "technical": [], "emotional": [], "action": [], "fillers": [], "power": [] }
}

Also categorize words from the text into the word buckets with their counts.`,
          },
          {
            role: "user",
            content: `Fix only genuine errors in this ${language} text:\n\n${writtenText}`,
          },
        ],
        model: "llama-3.1-8b-instant",
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_tokens: 3000,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Timeout")), 30_000)
      ),
    ]) as any;

    const parsed = JSON.parse(
      completion.choices[0]?.message?.content || "{}"
    );
    const wordCount = writtenText.trim().split(/\s+/).filter(Boolean).length;
    const sentenceCount = writtenText
      .split(/[.!?]+/)
      .filter((s) => s.trim()).length;

    const errors = (parsed.writingErrors || [])
      .map((e: any) => {
        const t = e.errorText?.trim();
        if (!t) return null;
        let si = writtenText.indexOf(t);
        if (si === -1) si = writtenText.toLowerCase().indexOf(t.toLowerCase());
        return si >= 0
          ? { ...e, startIndex: si, endIndex: si + t.length }
          : null;
      })
      .filter(Boolean);

    let { grammarScore, vocabularyScore, coherenceScore } =
      parsed.metrics || {};
    if (!grammarScore) {
      const ded = errors.reduce(
        (a: number, e: any) =>
          a +
          (e.severity === "major" ? 15 : e.severity === "moderate" ? 7 : 3),
        0
      );
      grammarScore = Math.max(0, 100 - ded);
    }
    if (!vocabularyScore) {
      const uniq = new Set(writtenText.toLowerCase().match(/\b\w+\b/g) || []);
      vocabularyScore = Math.max(
        50,
        Math.min(
          100,
          Math.round((uniq.size / wordCount) * 60 + 30)
        )
      );
    }
    if (!coherenceScore) {
      const avg = wordCount / Math.max(sentenceCount, 1);
      coherenceScore =
        avg >= 10 && avg <= 25 ? 85 : avg < 5 || avg > 35 ? 60 : 70;
    }

    return {
      writingErrors: errors,
      correctedText: parsed.correctedText || writtenText,
      metrics: {
        wordsSpoken: wordCount,
        sentenceCount,
        grammarScore: Math.round(grammarScore),
        vocabularyScore: Math.round(vocabularyScore),
        coherenceScore: Math.round(coherenceScore),
        totalSpeakingTime: "N/A",
        actualDuration: "N/A",
        speechPace: 0,
        clarityScore: 0,
        confidenceScore: 0,
        fillerWordCount: 0,
        pauseCount: 0,
      },
      transcript: [],
      feedback: parsed.feedback || {
        summary: "Analysis complete.",
        strengths: [],
        improvements: [],
        actionItems: [],
        closingNote: "Keep practising!",
      },
      wordBuckets: parsed.wordBuckets
    };
  } catch {
    const wordCount =
      writtenText?.trim().split(/\s+/).filter(Boolean).length || 0;
    return {
      writingErrors: [],
      correctedText: writtenText,
      metrics: {
        wordsSpoken: wordCount,
        sentenceCount: 0,
        grammarScore: 70,
        vocabularyScore: 65,
        coherenceScore: 65,
        totalSpeakingTime: "N/A",
        actualDuration: "N/A",
        speechPace: 0,
        clarityScore: 0,
        confidenceScore: 0,
        fillerWordCount: 0,
        pauseCount: 0,
      },
      transcript: [],
      feedback: {
        summary: "Analysis encountered an error.",
        strengths: ["You completed a writing session"],
        improvements: ["Try again for detailed feedback"],
        actionItems: ["Practice daily writing"],
        closingNote: "Unable to analyse right now. Please try again.",
      },
    };
  }
};