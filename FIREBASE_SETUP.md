# Firebase Setup Guide for Cross-Device Sync

Your app now supports syncing data across devices using Firebase! Here's how to set it up:

## Step 1: Create a Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click "Add project"
3. Enter project name: `speakmirror` (or your preferred name)
4. Follow the setup wizard (you can disable Google Analytics if not needed)

## Step 2: Enable Firestore Database

1. In your Firebase project, go to **Build > Firestore Database**
2. Click "Create database"
3. Start in **production mode** (we'll set rules next)
4. Choose a Cloud Firestore location (pick closest to your users)

## Step 3: Enable Firebase Storage

1. Go to **Build > Storage**
2. Click "Get started"
3. Start in **production mode**
4. Use the same location as Firestore

## Step 4: Set Security Rules

### Firestore Rules
In **Firestore > Rules**, paste this:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Users can only read/write their own data
    match /users/{email} {
      allow read, write: if request.auth != null && request.auth.token.email == email;
      
      // Sessions subcollection
      match /sessions/{sessionId} {
        allow read, write: if request.auth != null && request.auth.token.email == email;
      }
    }
  }
}
```

### Storage Rules
In **Storage > Rules**, paste this:

```javascript
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // Users can only access their own media files
    match /users/{email}/media/{allPaths=**} {
      allow read, write: if request.auth != null && request.auth.token.email == email;
    }
  }
}
```

## Step 5: Get Your Firebase Configuration

1. In Firebase Console, go to **Project Settings** (gear icon)
2. Scroll down to "Your apps"
3. Click the **Web** icon (`</>`)
4. Register your app (name: "SpeakMirror Web")
5. Copy the `firebaseConfig` object

## Step 6: Update Your Code

Open `services/firebaseService.ts` and replace the config:

```typescript
const firebaseConfig = {
  apiKey: "YOUR_ACTUAL_API_KEY",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abcdef123456"
};
```

## Step 7: Enable Authentication

1. Go to **Build > Authentication**
2. Click "Get started"
3. Enable **Google** sign-in provider
4. Add your domain to authorized domains if needed

## How It Works

### Automatic Sync
- **Profile Data**: Voice samples, languages, name synced when you login
- **Sessions**: All recordings automatically uploaded to cloud
- **Media Files**: Videos stored in Firebase Storage

### Multi-Device Access
1. Login on Device A → Record sessions
2. Login on Device B with same email → All data appears!

### Data Storage Structure
```
Firestore:
/users/{email}/
  - name, languages, voiceSamples
  /sessions/{sessionId}/
    - All session metadata

Storage:
/users/{email}/media/{sessionId}.webm
```

## Toggle Cloud Sync

In `services/storageService.ts`:
```typescript
const USE_CLOUD_SYNC = true; // Set to false to use local-only storage
```

## Cost Considerations

Firebase free tier includes:
- **Firestore**: 1 GB storage, 50K reads/day, 20K writes/day
- **Storage**: 5 GB storage, 1 GB downloads/day
- **Authentication**: Unlimited

For typical usage (10-20 sessions/month), you'll stay within free tier.

## Troubleshooting

### "Permission Denied" Error
- Check Firestore/Storage rules are published
- Verify you're logged in with Google
- Email in code matches authenticated email

### Data Not Syncing
- Open browser console (F12) and check for errors
- Verify Firebase config is correct
- Check internet connection

### "Firebase not initialized"
- Make sure firebaseConfig has real values (not placeholders)
- Check browser console for initialization errors

## Testing

1. **Login** on your computer
2. **Create a voice profile** and record a session
3. **Logout** and login on another device/browser
4. Your data should appear automatically!

---

**Need Help?** Check Firebase Console > Usage to see if data is being written.
