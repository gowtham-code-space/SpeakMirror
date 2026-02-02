<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# 🎥 SpeakMirror 2.0 - Video-Based Language Learning Platform

> Transform your language learning with AI-powered video analysis, real-time feedback, and accurate progress tracking.

## ✨ Features

### 🎬 Video Recording
- **Camera-based sessions** with live preview
- High-quality video capture (1280x720)
- Professional recording interface
- Real-time recording indicators

### 🤖 AI-Powered Analysis
- Voice recognition and filtering
- Confidence & clarity scoring
- Grammar corrections
- Pronunciation feedback
- Personalized coaching tips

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

## 🚀 Quick Start

**Prerequisites:** Node.js 16+, Modern browser with camera

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set environment variables** in `.env.local`:
   ```env
   GROQ_API_KEY=your_groq_api_key_here
   DEEPGRAM_API_KEY=your_deepgram_key_here (optional)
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

- **Language Learning**: Practice speaking foreign languages
- **Pronunciation Training**: Get AI feedback on clarity
- **Public Speaking**: Improve confidence and fluency
- **Interview Prep**: Practice answering questions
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
