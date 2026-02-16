<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# 🎥 SpeakMirror 2.0 - Video-Based Language Learning Platform

> Transform your language learning with AI-powered video analysis, real-time feedback, and accurate progress tracking.

## ✨ Features

### 🎬 Video Recording & Upload
- **Camera-based sessions** with live preview
- **Upload existing videos** for analysis (NEW!)
- High-quality video capture (1280x720)
- Professional dual-mode interface
- Real-time recording indicators
- Support for MP4, WebM, MOV formats
- Automatic audio extraction from uploads

### 🤖 AI-Powered Analysis
- Voice recognition and filtering
- **Improved confidence & clarity scoring**
- Grammar corrections
- Pronunciation feedback
- Personalized coaching tips
- Word-based intelligent scoring

### 📊 Advanced Statistics
- **Accurate time tracking** (Indian Standard Time)
- Session duration with precise timestamps
- Total words spoken counter
- Day streak tracking 🔥
- Average confidence & clarity metrics
- Practice time analytics

### 🎨 Modern SaaS UI
- Beautiful gradient designs
- Responsive mobile-first layout
- Smooth animations & transitions
- Intuitive navigation
- Professional dashboard

### 🌐 Multi-Language Support
- 🇬🇧 English
- 🇮🇳 Tamil (தமிழ்)
- 🇪🇸 Spanish
- 🇫🇷 French
- 🇨🇳 Mandarin
- 🇩🇪 German

## 🎯 How It Works

### Record Mode:
1. Select your language
2. Click "Start Recording"
3. Speak naturally
4. Stop recording
5. Get instant AI feedback

### Upload Mode (NEW!):
1. Select your language
2. Click "Upload Video"
3. Choose a video file (MP4, WebM, MOV)
4. Preview and analyze
5. Get detailed feedback

## 🚀 Quick Start

**Prerequisites:** Node.js 16+, Modern browser with camera

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set environment variables** in `.env.local`:
   ```env
   GROQ_API_KEY=your_groq_api_key_here
  ✨ [Feature Updates](./FEATURE_UPDATES.md) - New features and improvements
-  DEEPGRAM_API_KEY=your_deepgram_key_here (optional)
   ```

3. **Run the app:**
   ```bash
   npm run dev
   ```

4. **Open browser:** `http://localhost:5173`

5. **Create voice profile** for your target language

6. **Start recording!** 🎥

## 📖 Documentation

- 📘 [Quick Start Guide](./QUICKSTART.md) - For users
- 🔧 [Upgrade Summary](./UPGRADE_SUMMARY.md) - Technical details
- 🔄 [Migration Guide](./MIGRATION_GUIDE.md) - For developers

## 🛠️ Tech Stack

- **Frontend:** React 19 + TypeScript
- **Styling:** Tailwind CSS
- **AI:** Groq (Llama 3.3) + Deepgram
- **Storage:** IndexedDB + LocalStorage
- **Build:** Vite
- **Icons:** Lucide React

## 📱 Browser Support

| Browser | Version | Support |
|---------|---------|---------|
| Chrome  | 80+     | ✅ Full |
| Edge    | 80+     | ✅ Full |
| Firefox | 75+     | ✅ Full |
| Safari  | 14+     | ✅ Full |
| Mobile  | Latest  | ✅ Full |

## 🎯 Use Cases

- **Conversation Analysis**: Upload and analyze recorded conversations (NEW!)
- **Pronunciation Training**: Get AI feedback on clarity
- **Public Speaking**: Improve confidence and fluency
- **Interview Prep**: Practice and review interview recordings
- **Accent Reduction**: Track pronunciation improvements
- **Video Call Review**: Analyze your performance in video meeting
- **Accent Reduction**: Track pronunciation improvements

## 🔒 Privacy & Security

- ✅ All data stored **locally** on your device
- ✅ No cloud uploads of videos
- ✅ Private and secure
- ✅ GDPR compliant
- ✅ You control your data

## 📊 What Gets Tracked

- Session videos (stored locally)
- Confidence & clarity scores
- Words spoken
- Filler words count
- Speech pace (WPM)
- Session timestamps (IST)
