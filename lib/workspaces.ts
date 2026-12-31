import { arrayRemove, arrayUnion, collection, doc, getDocsFromServer, query, updateDoc, where } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';
import { mailOf } from './auth';

// workspaces/<id>: Besitzer und Mitglieder als kleingeschriebene Google-Adressen
export type Workspace = { id: string; owner: string; members: string[] };

export async function myWorkspaces(user: User): Promise<Workspace[]> {
  const snap = await getDocsFromServer(query(collection(db, 'workspaces'), where('members', 'array-contains', mailOf(user))));
  return snap.docs.map((d) => ({ id: d.id, owner: d.data().owner, members: d.data().members }));
}

// Gründen läuft über den Server: Nur er sieht, ob unter dem Namen schon Daten liegen.
export async function foundWorkspace(user: User, id: string): Promise<void> {
  const res = await fetch('/api/workspaces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Hat nicht geklappt. Versuch es nochmals.');
}

export const inviteMember = (id: string, mail: string) => updateDoc(doc(db, 'workspaces', id), { members: arrayUnion(mail) });
export const removeMember = (id: string, mail: string) => updateDoc(doc(db, 'workspaces', id), { members: arrayRemove(mail) });
