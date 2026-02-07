import { SessionData, UserProfile } from '../types';

const SESSIONS_KEY = 'speakmirror_sessions';
const PROFILE_KEY = 'speakmirror_profile';
// --- IndexedDB Configuration for Large Media Files (Audio/Video) ---
const DB_NAME = 'SpeakMirrorMediaDB';
const STORE_NAME = 'media_blobs';

const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const saveMediaBlob = async (id: string, blob: Blob): Promise<void> => {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(blob, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    console.warn("IndexedDB save failed", error);
  }
};

export const getMediaBlob = async (id: string): Promise<Blob | null> => {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.get(id);
        request.onsuccess = () => resolve(request.result as Blob || null);
        request.onerror = () => reject(request.error);
    });  
  } catch (error) {
    console.warn("IndexedDB read failed", error);
    return null;
  }
};

// Backward compatibility aliases
export const saveAudioBlob = saveMediaBlob;
export const getAudioBlob = getMediaBlob;

export const loadSessionMedia = async (sessionId: string): Promise<string | undefined> => {
    const blob = await getMediaBlob(sessionId);
    if (blob) {
        return URL.createObjectURL(blob);
    }
    return undefined;
};

// Backward compatibility
export const loadSessionAudio = loadSessionMedia;

// ----------------------------------------------------

export const saveSession = async (session: SessionData, mediaBlob?: Blob): Promise<void> => {
  const existing = getSessions();
  
  // If we have a blob (audio or video), save it to IndexedDB first
  if (mediaBlob) {
     await saveMediaBlob(session.id, mediaBlob);
  }

  // Remove volatile blob URLs before saving metadata to LocalStorage
  // We will re-hydrate them on load using loadSessionMedia
  const sessionToSave = { ...session, videoUrl: undefined, audioUrl: undefined };

  const updated = [sessionToSave, ...existing];
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn("Storage full (Text metadata), removing oldest session");
    // Simple strategy: remove last
    if (updated.length > 0) {
        updated.pop();
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
    }
  }
};

export const getSessions = (): SessionData[] => {
  const data = localStorage.getItem(SESSIONS_KEY);
  return data ? JSON.parse(data) : [];
};

// Delete a session by ID (removes from LocalStorage and IndexedDB)
export const deleteSession = async (sessionId: string): Promise<void> => {
  try {
    // Remove from LocalStorage
    const sessions = getSessions();
    const updated = sessions.filter(s => s.id !== sessionId);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
    
    // Remove media blob from IndexedDB
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(sessionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    console.warn("Failed to delete session media", error);
  }
};

// Load sessions from cloud and merge with local
export const getSessionById = (id: string): SessionData | undefined => {
  const sessions = getSessions();
  return sessions.find(s => s.id === id);
};

export const saveProfile = (profile: UserProfile): void => {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
};

export const getProfile = (): UserProfile => {
  const data = localStorage.getItem(PROFILE_KEY);
  if (!data) return { name: 'User', languages: ['English'] };

  const parsed = JSON.parse(data);

  if (!parsed.languages || !Array.isArray(parsed.languages) || parsed.languages.length === 0) {
    parsed.languages = ['English'];
  }

  if (!parsed.name) {
    parsed.name = 'User';
  }

  return parsed as UserProfile;
};

// --- Data Export/Import for Manual Sync ---

const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

const base64ToBlob = (base64: string): Promise<Blob> => {
  return fetch(base64).then(res => res.blob());
};

export const exportAllData = async (): Promise<string> => {
  const sessions = getSessions();
  const profile = getProfile();
  
  // Export Media
  const mediaMap: Record<string, string> = {};
  for (const session of sessions) {
      try {
        const blob = await getMediaBlob(session.id);
        if (blob) {
            mediaMap[session.id] = await blobToBase64(blob);
        }
      } catch (e) {
          console.warn(`Failed to export media for session ${session.id}`, e);
      }
  }

  const exportObject = {
      timestamp: new Date().toISOString(),
      profile,
      sessions,
      media: mediaMap
  };

  return JSON.stringify(exportObject);
};

export const importAllData = async (jsonString: string): Promise<boolean> => {
    try {
        const data = JSON.parse(jsonString);
        
        if (!data.sessions || !data.profile) {
            throw new Error("Invalid import file format");
        }

        // Restore Profile
        saveProfile(data.profile);

        // Restore Sessions
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(data.sessions));

        // Restore Media
        if (data.media) {
            for (const [id, base64] of Object.entries(data.media)) {
                // @ts-ignore
                const blob = await base64ToBlob(base64 as string);
                await saveMediaBlob(id, blob);
            }
        }
        
        return true;
    } catch (e) {
        console.error("Import failed:", e);
        return false;
    }
};
