import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Database, getDatabase } from 'firebase/database';

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

function readFirebaseEnv(): FirebaseEnvConfig | null {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim();
  const databaseURL = (import.meta.env.VITE_FIREBASE_DATABASE_URL ?? '').trim();
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim();

  if (!apiKey || !databaseURL || !projectId) {
    return null;
  }

  return {
    apiKey,
    authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
    databaseURL,
    projectId,
    storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
    messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
    appId: (import.meta.env.VITE_FIREBASE_APP_ID ?? '').trim(),
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;

export function isFirebaseConfigured(): boolean {
  return readFirebaseEnv() !== null;
}

export function getRealtimeDb(): Database | null {
  if (cachedDb) return cachedDb;
  const cfg = readFirebaseEnv();
  if (!cfg) return null;

  try {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
    cachedDb = getDatabase(cachedApp);
    return cachedDb;
  } catch (err) {
    console.error('[17 Açar] Firebase başlatılamadı:', err);
    return null;
  }
}

const TAB_UID_KEY = 'okey17_tab_client_uid';

/**
 * Uses `sessionStorage` so:
 * - Every separate browser tab gets its OWN distinct player UID (crucial when testing 2+ players on the same device!),
 * - Refreshing the SAME tab preserves the exact same UID for seamless reconnect!
 */
export function getOrCreateClientUid(): string {
  try {
    const existing = sessionStorage.getItem(TAB_UID_KEY);
    if (existing && existing.length >= 8) return existing;
    const fresh = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(TAB_UID_KEY, fresh);
    return fresh;
  } catch {
    return `u_${Math.random().toString(36).slice(2, 12)}`;
  }
}
