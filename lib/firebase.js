// lib/firebase.js
import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";

// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDMGRCWXNbsREEpqphcxXjDINvRqPZhDTU",
  authDomain: "werkstatt-hub.firebaseapp.com",
  projectId: "werkstatt-hub",
  storageBucket: "werkstatt-hub.firebasestorage.app",
  messagingSenderId: "697004172905",
  appId: "1:697004172905:web:549fdcc5f26267e8f464f8",
  measurementId: "G-98GVJQHJZQ"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);

// Nur für lokale Tests: gegen die Firebase-Emulatoren statt gegen die echten Daten.
if (process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === '1') {
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
}
