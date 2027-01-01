// Serverzugang zur Datenbank. Mit FIREBASE_SERVICE_ACCOUNT meldet sich der Server
// als solcher an, die Zugriffsregeln erkennen ihn am Merkmal "server".
import { cert, getApp, getApps, initializeApp as initializeAdmin, type App } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import type { FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithCustomToken } from 'firebase/auth';
import { firebaseConfig } from '../firebaseConfig';

const EMULATOR = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === '1';
if (EMULATOR) process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';

export const serverConfigured = () => EMULATOR || !!process.env.FIREBASE_SERVICE_ACCOUNT;

function admin(): App {
  if (getApps().length > 0) return getApp();
  if (EMULATOR) return initializeAdmin({ projectId: firebaseConfig.projectId });
  return initializeAdmin({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT!)), projectId: firebaseConfig.projectId });
}

let pending: Promise<unknown> | null = null;

export async function signInServer(app: FirebaseApp): Promise<void> {
  if (!serverConfigured()) return;
  pending ??= (async () => {
    const auth = getAuth(app);
    if (EMULATOR) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    await signInWithCustomToken(auth, await getAdminAuth(admin()).createCustomToken('shedsync-server', { server: true }));
  })().catch((e) => { pending = null; throw e; });
  await pending;
}

// Bestätigte Google-Adresse zum Anmelde-Token aus der App, oder null.
export async function mailForToken(token: string): Promise<string | null> {
  try {
    const { email, email_verified } = await getAdminAuth(admin()).verifyIdToken(token);
    return email && email_verified ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}
