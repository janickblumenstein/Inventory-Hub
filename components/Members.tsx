"use client";

import { useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { mailOf, signOutUser } from '../lib/auth';
import { MAIL_LOGIN } from '../lib/login';
import { inviteMember, removeMember } from '../lib/workspaces';

export default function Members() {
  const { user, workspace, reloadWorkspaces } = useWorkspace();
  const [mail, setMail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!user || !workspace) return null;
  const isOwner = mailOf(user) === workspace.owner;

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    setMessage('');
    try { await action(); await reloadWorkspaces(); setMessage(done); } catch { setMessage('Hat nicht geklappt. Versuch es nochmals.'); } finally { setBusy(false); }
  };

  const invite = (e: React.FormEvent) => {
    e.preventDefault();
    const address = mail.trim().toLowerCase();
    if (!address) return;
    run(async () => { await inviteMember(workspace.id, address); setMail(''); }, `${address} ist eingeladen. Gib der Person die Adresse ${window.location.origin}, eine Mail geht nicht raus.`);
  };

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8">
      <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-1">👥 Mitglieder</h2>
      <p className="text-sm text-slate-600">Alle Mitglieder sehen und ändern das ganze Inventar von „{workspace.id}“.</p>
      <ul className="mt-4 divide-y divide-slate-100">
        {workspace.members.map((m) => (
          <li key={m} className="flex items-center justify-between gap-3 py-2 text-sm text-slate-800">
            <span className="min-w-0 break-all">{m}{m === workspace.owner && <span className="text-slate-500"> (Besitzer)</span>}</span>
            {isOwner && m !== workspace.owner && (
              <button type="button" disabled={busy} onClick={() => { if (confirm(`${m} entfernen? Auch der KI-Schlüssel dieser Person funktioniert dann nicht mehr.`)) run(() => removeMember(workspace.id, m), `${m} ist entfernt.`); }} className="shrink-0 font-bold text-red-700 px-2 py-2">Entfernen</button>
            )}
          </li>
        ))}
      </ul>
      {isOwner ? (
        <form onSubmit={invite} className="mt-4 flex gap-2">
          <input type="email" required aria-label={MAIL_LOGIN ? 'Mailadresse' : 'Google-Adresse'} placeholder={MAIL_LOGIN ? 'Mailadresse' : 'Google-Adresse'} value={mail} onChange={(e) => setMail(e.target.value)} className="flex-1 min-w-0 p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 outline-none focus:border-orange-500" />
          <button type="submit" disabled={busy} className="shrink-0 bg-slate-800 text-white text-sm font-bold px-4 rounded-xl disabled:opacity-50">Einladen</button>
        </form>
      ) : <p className="mt-3 text-xs text-slate-500">Einladen kann nur der Besitzer.</p>}
      {message && <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
      <button type="button" onClick={() => { signOutUser().catch(() => setMessage('Abmelden hat nicht geklappt.')); }} className="mt-4 text-sm text-slate-600 underline">{user.email} abmelden</button>
    </div>
  );
}
