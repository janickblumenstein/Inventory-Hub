// Google-Anmeldung. Google sperrt sie in der Android-WebView, darum läuft sie dort
// über das native Plugin, und die Web-App übernimmt danach dessen Anmeldung.
import { connectAuthEmulator, getAuth, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut, type Auth, type User } from 'firebase/auth';
import { app } from './firebase';

let auth: Auth | null = null;

const native = () => {
  const cap = (window as any).Capacitor;
  return cap?.isNativePlatform?.() ? cap : null;
};

function currentAuth(): Auth {
  if (!auth) {
    auth = native() ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
    if (process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === '1') connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }
  return auth;
}

export const watchUser = (onUser: (user: User | null) => void) => onAuthStateChanged(currentAuth(), onUser);

export const mailOf = (user: User | null) => (user?.email || '').toLowerCase();

export async function signInWithGoogle(): Promise<void> {
  const cap = native();
  if (!cap) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(currentAuth(), provider);
    return;
  }
  if (!cap.isPluginAvailable?.('FirebaseAuthentication')) throw new Error('app-outdated');
  const result = await cap.Plugins.FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
  const idToken = result?.credential?.idToken;
  if (!idToken) throw new Error('no-token');
  await signInWithCredential(currentAuth(), GoogleAuthProvider.credential(idToken));
}

export async function signOutUser(): Promise<void> {
  const cap = native();
  if (cap?.isPluginAvailable?.('FirebaseAuthentication')) await cap.Plugins.FirebaseAuthentication.signOut().catch(() => {});
  await signOut(currentAuth());
}

export function signInProblem(e: unknown): string {
  const text = `${(e as any)?.code || ''} ${(e as any)?.message || ''}`;
  if (/popup-closed|cancell?ed/i.test(text)) return '';
  if (/app-outdated/.test(text)) return 'Diese App-Version kann die Google-Anmeldung noch nicht. Installiere die neue Version.';
  if (/popup-blocked/.test(text)) return 'Der Browser hat das Anmeldefenster blockiert. Erlaube Pop-ups für diese Seite.';
  if (/unauthorized-domain/.test(text)) return 'Diese Adresse ist in Firebase noch nicht für die Anmeldung freigegeben.';
  if (/operation-not-allowed|configuration-not-found/.test(text)) return 'Die Google-Anmeldung ist in Firebase noch nicht eingeschaltet.';
  return 'Die Anmeldung hat nicht geklappt. Versuch es nochmals.';
}
