"use client";

import { useState } from 'react';
import type { User } from 'firebase/auth';
import { signInProblem, signInWithGoogle, signOutUser } from '../lib/auth';
import { MAIL_LOGIN } from '../lib/login';
import MailSignIn from './MailSignIn';
import { foundWorkspace, type Workspace } from '../lib/workspaces';

type Props = { loading: boolean; user: User | null; workspaces: Workspace[]; failed: boolean; onOpen: (id: string) => void; onReload: () => Promise<void> };

const PRIMARY = 'w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-4 rounded-xl transition text-lg disabled:opacity-50';

export default function SignIn({ loading, user, workspaces, failed, onOpen, onReload }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const run = async (action: () => Promise<void>, explain: (e: unknown) => string) => {
    setBusy(true);
    setProblem('');
    try { await action(); } catch (e) { setProblem(explain(e)); } finally { setBusy(false); }
  };

  const found = (e: React.FormEvent) => {
    e.preventDefault();
    const id = name.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!id || !user) return;
    run(async () => { await foundWorkspace(user, id); await onReload(); onOpen(id); }, (err) => (err as Error).message);
  };

  if (loading) return <div className="min-h-screen bg-slate-50 p-8 flex items-center justify-center text-slate-500 font-medium">Lade ShedSync...</div>;

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4">
      <div className="bg-white p-8 rounded-2xl shadow-2xl max-w-md w-full text-center">
        <h1 className="text-3xl font-black text-slate-900 mb-2">Shed<span className="text-orange-500">Sync</span></h1>

        {!user && (
          <>
            <p className="text-slate-500 mb-8 font-medium">Melde Dich an, um Deine Werkstatt zu öffnen.</p>
            <button type="button" disabled={busy} onClick={() => run(signInWithGoogle, signInProblem)} className={PRIMARY}>
              {busy ? 'Einen Moment…' : 'Mit Google anmelden'}
            </button>
            {MAIL_LOGIN && <MailSignIn />}
          </>
        )}

        {user && failed && (
          <>
            <p className="text-slate-600 my-6">Deine Werkstätten konnten nicht geladen werden.</p>
            <button type="button" disabled={busy} onClick={() => run(onReload, () => '')} className={PRIMARY}>Nochmals versuchen</button>
          </>
        )}

        {user && !failed && (
          <>
            {workspaces.length > 0 && (
              <div className="mt-6 space-y-2">
                <p className="text-slate-500 font-medium mb-3">Welche Werkstatt möchtest Du betreten?</p>
                {workspaces.map((w) => (
                  <button key={w.id} type="button" onClick={() => onOpen(w.id)} className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl text-lg font-bold text-slate-900 hover:border-orange-500 break-words">{w.id}</button>
                ))}
              </div>
            )}
            <form onSubmit={found} className="mt-8 text-left">
              <label className="block">
                <span className="block text-sm font-bold text-slate-700 mb-2">Neue Werkstatt gründen</span>
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="z.B. meine-werkstatt" maxLength={60} required className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 outline-none focus:border-orange-500" />
              </label>
              <button type="submit" disabled={busy} className="mt-3 w-full bg-slate-800 text-white font-bold py-3 rounded-xl disabled:opacity-50">{busy ? 'Einen Moment…' : 'Gründen'}</button>
            </form>
            <p className="text-sm text-slate-500 mt-4 text-left">Willst Du bei jemandem mitmachen? Lass Dich mit der Adresse {user.email} einladen und öffne die App danach neu.</p>
          </>
        )}

        {problem && <p role="alert" className="mt-4 text-sm font-medium text-red-700">{problem}</p>}
        {user && <button type="button" onClick={() => run(signOutUser, signInProblem)} className="mt-6 text-sm text-slate-500 underline">Abmelden</button>}
      </div>
    </div>
  );
}
