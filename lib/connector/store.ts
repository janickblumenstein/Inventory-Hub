// Datenzugriff der Claude-Verbindung auf dem Server
import { initializeApp } from 'firebase/app';
import { addDoc, collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, where, writeBatch } from 'firebase/firestore/lite';
import { firebaseConfig } from '../firebaseConfig';
import { resolveCategories, type CategoryConfig } from '../categories';
import type { Place } from '../places';
import { hashKey } from './key';

const db = getFirestore(initializeApp(firebaseConfig, 'connector'));
if (process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === '1') connectFirestoreEmulator(db, '127.0.0.1', 8080);

export type Item = { id: string; name?: string; [key: string]: any };

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Liefert den Workspace, zu dem der Schlüssel gehört, oder null.
export async function workspaceForKey(key: string): Promise<string | null> {
  const match = key.match(/^([a-z0-9-]{1,100})\.[0-9a-f]{48}$/);
  if (!match) return null;
  const stored = (await getDoc(doc(db, 'workspaces', match[1], 'settings', 'claude'))).data()?.keyHash;
  return typeof stored === 'string' && safeEqual(stored, await hashKey(key)) ? match[1] : null;
}

export class Store {
  constructor(private workspaceId: string) {}

  private col = (name: string) => collection(db, 'workspaces', this.workspaceId, name);
  private itemRef = (id: string) => doc(this.col('items'), id);

  async places(): Promise<Place[]> {
    return (await getDocs(this.col('locations'))).docs.map((d) => ({ id: d.id, ...d.data() }) as Place);
  }
  async items(): Promise<Item[]> {
    return (await getDocs(this.col('items'))).docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  async categories(): Promise<CategoryConfig[]> {
    return resolveCategories((await getDoc(doc(this.col('settings'), 'main'))).data()?.categories);
  }
  async loans(): Promise<any[]> {
    return (await getDocs(query(this.col('loans'), where('status', '==', 'active')))).docs.map((d) => d.data());
  }
  async createPlace(place: Record<string, unknown>): Promise<string> {
    return (await addDoc(this.col('locations'), place)).id;
  }
  async createItems(items: Record<string, unknown>[]): Promise<string[]> {
    const batch = writeBatch(db);
    const ids = items.map((data) => {
      const ref = doc(this.col('items'));
      batch.set(ref, data);
      return ref.id;
    });
    await batch.commit();
    return ids;
  }
  async updateItem(id: string, change: Record<string, unknown>, delta = 0) {
    const batch = writeBatch(db);
    batch.update(this.itemRef(id), change);
    if (delta !== 0) batch.set(doc(collection(this.itemRef(id), 'movements')), { delta, at: new Date().toISOString() });
    await batch.commit();
  }
  async deleteItems(ids: string[]) {
    const batch = writeBatch(db);
    ids.forEach((id) => batch.delete(this.itemRef(id)));
    await batch.commit();
  }
}
