import { addDoc, collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { newLocationCode, type Place, type RootMap } from './places';

export async function loadPlaces(workspaceId: string): Promise<Place[]> {
  const snap = await getDocs(collection(db, 'workspaces', workspaceId, 'locations'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Place);
}

const rootMapRef = (workspaceId: string) => doc(db, 'workspaces', workspaceId, 'settings', 'map');

export const loadRootMap = async (workspaceId: string): Promise<RootMap> => (await getDoc(rootMapRef(workspaceId))).data() || {};

export const saveRootMap = (workspaceId: string, change: Partial<RootMap>) => setDoc(rootMapRef(workspaceId), change, { merge: true });

export const updatePlace = (workspaceId: string, id: string, change: Partial<Place>) =>
  updateDoc(doc(db, 'workspaces', workspaceId, 'locations', id), change);

export async function createPlace(workspaceId: string, place: Omit<Place, 'id'>): Promise<Place> {
  const data = { code: newLocationCode(), imageUrl: '', ...place, createdAt: new Date().toISOString() };
  const ref = await addDoc(collection(db, 'workspaces', workspaceId, 'locations'), data);
  return { id: ref.id, ...data };
}
