"use client";

import { useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';

type Props = { name: string; host: string; denyUrl: string; request: { client: string; redirect: string; challenge: string; state: string } };

export default function ApproveConnection({ name, host, denyUrl, request }: Props) {
  const { user, workspaceId, workspaces } = useWorkspace();
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const target = chosen || workspaceId || '';

  const approve = async () => {
    if (!user) return;
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch('/api/oauth/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ ...request, workspaceId: target }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      window.location.href = body.redirect;
    } catch (e) {
      setProblem((e as Error).message || 'Hat nicht geklappt. Versuch es nochmals.');
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 max-w-md w-full">
        <h1 className="text-xl font-bold text-slate-900">„{name}“ verbinden?</h1>
        <p className="mt-3 text-slate-700">Diese KI kann danach das ganze Inventar lesen und ändern. Du wirst zurückgeleitet an <strong className="break-all">{host}</strong>.</p>
        <p className="mt-2 text-sm text-slate-600">Stimme nur zu, wenn Du die Verbindung gerade selbst gestartet hast.</p>
        <label className="block mt-5">
          <span className="block text-sm font-bold text-slate-700 mb-2">Werkstatt</span>
          <select value={target} onChange={(e) => setChosen(e.target.value)} className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-slate-900">
            {workspaces.map((w) => <option key={w.id} value={w.id}>{w.id}</option>)}
          </select>
        </label>
        <p className="mt-3 text-sm text-slate-600 break-all">Angemeldet als {user?.email}</p>
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={approve} disabled={busy} className="flex-1 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl disabled:opacity-50">{busy ? 'Einen Moment…' : 'Verbinden'}</button>
          <a href={denyUrl} className="px-5 py-3 font-bold text-slate-700 border border-slate-300 rounded-xl">Ablehnen</a>
        </div>
        {problem && <p role="alert" className="mt-4 text-sm font-medium text-red-700">{problem}</p>}
      </div>
    </main>
  );
}
