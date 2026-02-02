# Migration Guide - SpeakMirror 2.0

## For Existing Users

### What Changed?
Your app now records **video** instead of just audio! This provides better learning insights.

### Will My Old Sessions Work?
✅ **Yes!** All your previous audio sessions are preserved and will continue to work normally.

## For Developers

### Required Browser Permissions
The app now requires:
- 📹 **Camera** access (for video recording)
- 🎤 **Microphone** access (for audio in video)

### Storage Changes
- `SpeakMirrorAudioDB` → `SpeakMirrorMediaDB`
- Old audio blobs are still accessible via backward-compatible functions

### API Changes

#### SessionData Interface
```typescript
// NEW FIELDS
startTime: string;     // Recording start timestamp
endTime: string;       // Recording end timestamp
videoUrl?: string;     // Video blob URL

// UPDATED
duration: number;      // Now calculated accurately from start/end
```

#### SessionMetrics Interface
```typescript
// NEW FIELDS
actualDuration: string;  // e.g., "2m 30s"
wordsSpoken: number;     // Total words in session
pauseCount: number;      // Number of pauses
```

### Function Updates

#### Storage Service
```typescript
// OLD
saveAudioBlob(id, blob);
getAudioBlob(id);
loadSessionAudio(id);

// NEW (with backward compatibility)
saveMediaBlob(id, blob);
getMediaBlob(id);
loadSessionMedia(id);

// OLD FUNCTIONS STILL WORK!
```

#### Dashboard Component
```typescript
// NEW: Uses loadSessionMedia instead of loadSessionAudio
const mediaUrl = await loadSessionMedia(session.id);
onSelectSession({ ...session, videoUrl: mediaUrl });
```

### Recording Changes

#### Old Flow
1. Request microphone
2. Record audio
3. Save audio blob

#### New Flow
1. Request camera + microphone
2. Record video
3. Extract audio from video
4. Save video blob
5. Process audio with AI

### Testing Checklist

- [ ] Test camera permission request
- [ ] Test video recording
- [ ] Test video playback in session report
- [ ] Test old audio sessions still work
- [ ] Test IST timezone display
- [ ] Test accurate duration tracking
- [ ] Test statistics calculation
- [ ] Test mobile responsiveness

### Common Issues

#### Camera Not Working?
```typescript
// Check browser support
if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
  alert("Camera not supported in this browser");
}
```

#### Video Blob Too Large?
Videos are stored in IndexedDB (supports up to ~500MB per origin).
For longer sessions, consider:
- Reducing video bitrate
- Implementing chunked storage
- Adding compression

#### Audio Extraction Fails?
Falls back to processing video directly:
```typescript
try {
  const audioBlob = await extractAudioFromVideo(videoBlob);
  audioBase64 = await blobToBase64(audioBlob);
} catch (error) {
  // Fallback: use video directly
  audioBase64 = await blobToBase64(videoBlob);
}
```

## Environment Variables

No changes needed! Same API keys:
- `GROQ_API_KEY` - For AI analysis
- `DEEPGRAM_API_KEY` - For transcription (optional)

## Performance Considerations

### Video Recording
- Default: 1280x720 @ 2.5 Mbps
- ~1.1 GB per hour of recording
- IndexedDB limit: varies by browser (usually 500MB-1GB)

### Recommendations
- Keep sessions under 10 minutes for optimal performance
- Clear old sessions periodically
- Monitor IndexedDB storage usage

## Deployment

### Build Command
```bash
npm run build
```

### No Changes Required For:
- Vite config
- Package.json dependencies
- Environment setup
- API integrations

## Support

### Browser Compatibility
- ✅ Chrome 80+
- ✅ Edge 80+
- ✅ Firefox 75+
- ✅ Safari 14+
- ✅ Mobile Chrome/Safari

### HTTPS Required
Video recording requires HTTPS (except localhost).

### Mobile Considerations
- Works on mobile browsers
- Uses front-facing camera by default
- Responsive UI optimized for touch

## Rollback Instructions

If you need to rollback to audio-only:

1. Revert `RecordingSession.tsx` imports:
```typescript
import { Mic } from 'lucide-react';
```

2. Use old recording logic (check git history)

3. Old data will continue to work

## Questions?

Check the [UPGRADE_SUMMARY.md](./UPGRADE_SUMMARY.md) for detailed technical changes.
