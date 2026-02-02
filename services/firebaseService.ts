// Firebase configuration and initialization
import { initializeApp } from "firebase/app";
import { getFirestore, collection, doc, setDoc, getDoc, getDocs, deleteDoc } from "firebase/firestore";
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { SessionData, UserProfile } from '../types';

// Firebase configuration
// IMPORTANT: For cross-device sync to work on Netlify, you MUST create a Firebase project 
// and replace these values with your actual credentials.
// If you leave these as defaults, the app will work LOCALLY (offline mode) but will not sync.
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

const isConfigured = !firebaseConfig.apiKey.includes("YOUR_API_KEY");

let app: any;
let db: any;
let storage: any;

if (isConfigured) {
  try {
    app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    storage = getStorage(app);
  } catch (e) {
    console.warn("Firebase initialization failed:", e);
  }
} else {
  console.log("Firebase not configured - App running in Offline/Local Mode. Cross-device sync is disabled.");
}

// Sync profile to Firebase
export const syncProfileToCloud = async (email: string, profile: UserProfile): Promise<void> => {
  if (!isConfigured || !email || !db) return;
  
  try {
    const userDocRef = doc(db, 'users', email);
    // ... existing code ...

    await setDoc(userDocRef, {
      name: profile.name,
      email: profile.email,
      languages: profile.languages,
      voiceSamples: profile.voiceSamples,
      updatedAt: new Date().toISOString()
    }, { merge: true });
    console.log('Profile synced to cloud');
  } catch (error) {
    console.error('Error syncing profile:', error);
  }
};

// Load profile from Firebase
export const loadProfileFromCloud = async (email: string): Promise<UserProfile | null> => {
  if (!email) return null;
  
  try {
    const userDocRef = doc(db, 'users', email);
    const docSnap = await getDoc(userDocRef);
    
    if (docSnap.exists()) {
      const data = docSnap.data();
      console.log('Profile loaded from cloud');
      return {
        name: data.name || 'User',
        email: data.email || email,
        languages: data.languages || ['English'],
        voiceSamples: data.voiceSamples || {}
      };
    }
    return null;
  } catch (error) {
    console.error('Error loading profile:', error);
    return null;
  }
};

// Sync session to Firebase (without video blob - store separately)
export const syncSessionToCloud = async (email: string, session: SessionData): Promise<void> => {
  if (!email) return;
  
  try {
    const sessionDocRef = doc(db, 'users', email, 'sessions', session.id);
    
    // Store session metadata (without video URL)
    const sessionData = {
      ...session,
      videoUrl: undefined, // Don't store blob URLs
      audioUrl: undefined,
      syncedAt: new Date().toISOString()
    };
    
    await setDoc(sessionDocRef, sessionData);
    console.log('Session synced to cloud:', session.id);
  } catch (error) {
    console.error('Error syncing session:', error);
  }
};

// Upload video/audio blob to Firebase Storage
export const uploadMediaToCloud = async (email: string, sessionId: string, blob: Blob): Promise<string> => {
  if (!email) throw new Error('No email provided');
  
  try {
    const storageRef = ref(storage, `users/${email}/media/${sessionId}.webm`);
    await uploadBytes(storageRef, blob);
    const downloadURL = await getDownloadURL(storageRef);
    console.log('Media uploaded to cloud:', downloadURL);
    return downloadURL;
  } catch (error) {
    console.error('Error uploading media:', error);
    throw error;
  }
};

// Load all sessions from Firebase
export const loadSessionsFromCloud = async (email: string): Promise<SessionData[]> => {
  if (!email) return [];
  
  try {
    const sessionsRef = collection(db, 'users', email, 'sessions');
    const querySnapshot = await getDocs(sessionsRef);
    
    const sessions: SessionData[] = [];
    querySnapshot.forEach((doc) => {
      sessions.push(doc.data() as SessionData);
    });
    
    console.log(`Loaded ${sessions.length} sessions from cloud`);
    return sessions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  } catch (error) {
    console.error('Error loading sessions:', error);
    return [];
  }
};

// Delete session from Firebase
export const deleteSessionFromCloud = async (email: string, sessionId: string): Promise<void> => {
  if (!email) return;
  
  try {
    const sessionDocRef = doc(db, 'users', email, 'sessions', sessionId);
    await deleteDoc(sessionDocRef);
    console.log('Session deleted from cloud:', sessionId);
  } catch (error) {
    console.error('Error deleting session:', error);
  }
};
