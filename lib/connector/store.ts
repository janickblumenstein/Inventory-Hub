// Datenzugriff der Claude-Verbindung auf dem Server
import { initializeApp } from 'firebase/app';
import { addDoc, arrayRemove, arrayUnion, collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, limit, query, runTransaction, setDoc, where, writeBatch } from 'firebase/firestore/lite';
import { firebaseConfig } from '../firebaseConfig';
import { resolveCategories, type CategoryConfig } from '../categories';
import type { Place } from '../places';
import { shoppingKey, type ShoppingLog } from '../shopping';
import { signInServer } from './access';
import { hashKey } from './key';

const app = initializeApp(firebaseConfig, 'connector');
const db = getFirestore(app);
if (process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === '1') connectFirestoreEmulator(db, '127.0.0.1', 8080);

export type Item = { id: string; name?: string; [key: string]: any };

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type Access = { workspaceId: string; person: string };

// Liefert Workspace und Person zum Schlüssel, oder null. Schlüssel von früher haben keine Person.
export async function accessForKey(key: string): Promise<Access | null> {
  const match = key.match(/^([a-z0-9-]{1,100})\.[0-9a-f]{48}$/);
  if (!match) return null;
  await signInServer(app);
  const workspace = doc(db, 'workspaces', match[1]);
  const hash = await hashKey(key);
  const person = (await getDoc(doc(workspace, 'keys', hash))).data()?.person;
  if (person) {
    // Wer nicht mehr Mitglied ist, kommt auch mit seinem Schlüssel nicht mehr rein.
    const members = (await getDoc(workspace)).data()?.members;
    return Array.isArray(members) && members.includes(person) ? { workspaceId: match[1], person } : null;
  }
  const stored = (await getDoc(doc(workspace, 'settings', 'claude'))).data()?.keyHash;
  return typeof stored === 'string' && safeEqual(stored, hash) ? { workspaceId: match[1], person: '' } : null;
}

export async function isMember(workspaceId: string, person: string): Promise<boolean> {
  await signInServer(app);
  const members = (await getDoc(doc(db, 'workspaces', workspaceId))).data()?.members;
  return Array.isArray(members) && members.includes(person);
}

// Speichert den Schlüssel eines per Anmeldung verbundenen KI-Programms, jeden nur einmal.
export async function saveAppKey(grant: { key: string; workspaceId: string; person: string; app: string }): Promise<boolean> {
  await signInServer(app);
  const workspace = doc(db, 'workspaces', grant.workspaceId);
  const ref = doc(workspace, 'keys', await hashKey(grant.key));
  return runTransaction(db, async (t) => {
    const members = (await t.get(workspace)).data()?.members;
    if (!Array.isArray(members) || !members.includes(grant.person) || (await t.get(ref)).exists()) return false;
    t.set(ref, { person: grant.person, app: grant.app, createdAt: new Date().toISOString() });
    return true;
  });
}

// Werkstätten von vor der Anmeldung haben Daten, aber keinen Besitzer. Ihn legt
// SHEDSYNC_OWNERS fest ("name=adresse, name=adresse"), damit niemand sonst sie übernimmt.
const isDesignatedOwner = (id: string, mail: string) => (process.env.SHEDSYNC_OWNERS || '').split(',')
  .some((entry) => entry.trim().toLowerCase() === `${id}=${mail}`);

export async function foundWorkspace(id: string, mail: string): Promise<'ok' | 'taken' | 'unclaimed'> {
  await signInServer(app);
  const workspace = doc(db, 'workspaces', id);
  const designated = isDesignatedOwner(id, mail);
  if (!designated) {
    const existing = await getDoc(workspace);
    if (!existing.exists()) {
      const parts = await Promise.all(['items', 'locations', 'settings', 'loans'].map((name) => getDocs(query(collection(workspace, name), limit(1)))));
      if (parts.some((p) => !p.empty)) return 'unclaimed';
    }
  }
  return runTransaction(db, async (t) => {
    const existing = await t.get(workspace);
    const { owner, members = [] } = existing.data() || {};
    // Der festgelegte Besitzer gewinnt, falls sich vor den Zugriffsregeln jemand eingetragen hat.
    if (owner && (owner === mail || !designated)) return members.includes(mail) ? 'ok' : 'taken';
    t.set(workspace, { owner: mail, members: [mail], createdAt: new Date().toISOString() });
    return 'ok';
  });
}

export class Store {
  constructor(private workspaceId: string, private person = '') {}

  // Hält fest, für wen die KI zuletzt etwas geändert hat.
  private stamp = () => (this.person ? { aiBy: this.person, aiAt: new Date().toISOString() } : {});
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
  async shoppingLog(): Promise<ShoppingLog> {
    return (await getDoc(doc(this.col('settings'), 'shopping'))).data()?.entries || {};
  }
  // Erledigt einen Einkauf in einem Zug: Items anpassen, Notizen löschen, Kauftag festhalten.
  async recordPurchases(day: string, bought: { name: string; item?: Item; change?: Record<string, unknown>; delta?: number }[]) {
    const batch = writeBatch(db);
    const entries: Record<string, unknown> = {};
    for (const { name, item, change, delta } of bought) {
      entries[shoppingKey(name)] = { name, dates: arrayUnion(day) };
      if (!item) continue;
      if (item.shoppingOnly) batch.delete(this.itemRef(item.id));
      else if (change) batch.update(this.itemRef(item.id), { ...change, ...this.stamp() });
      if (delta) batch.set(doc(collection(this.itemRef(item.id), 'movements')), { delta, at: new Date().toISOString() });
    }
    batch.set(doc(this.col('settings'), 'shopping'), { entries }, { merge: true });
    await batch.commit();
  }
  async forgetPurchases(day: string, names: string[]) {
    const entries = Object.fromEntries(names.map((name) => [shoppingKey(name), { dates: arrayRemove(day) }]));
    await setDoc(doc(this.col('settings'), 'shopping'), { entries }, { merge: true });
  }
  async setRhythms(rhythms: { name: string; rhythm: number; rhythmBy: 'ki' | 'hand' }[]) {
    const entries = Object.fromEntries(rhythms.map((r) => [shoppingKey(r.name), r]));
    await setDoc(doc(this.col('settings'), 'shopping'), { entries }, { merge: true });
  }
  async createPlace(place: Record<string, unknown>): Promise<string> {
    return (await addDoc(this.col('locations'), place)).id;
  }
  async createItems(items: Record<string, unknown>[]): Promise<string[]> {
    const batch = writeBatch(db);
    const ids = items.map((data) => {
      const ref = doc(this.col('items'));
      batch.set(ref, { ...data, ...this.stamp() });
      return ref.id;
    });
    await batch.commit();
    return ids;
  }
  async updateItem(id: string, change: Record<string, unknown>, delta = 0) {
    const batch = writeBatch(db);
    batch.update(this.itemRef(id), { ...change, ...this.stamp() });
    if (delta !== 0) batch.set(doc(collection(this.itemRef(id), 'movements')), { delta, at: new Date().toISOString() });
    await batch.commit();
  }
  async deleteItems(ids: string[]) {
    const batch = writeBatch(db);
    ids.forEach((id) => batch.delete(this.itemRef(id)));
    await batch.commit();
  }
}
