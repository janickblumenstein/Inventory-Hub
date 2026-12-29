"use client";

import { useEffect, useState } from 'react';
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { createKey, hashKey } from '../lib/connector/key';

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <span className="block text-xs font-semibold text-slate-500 mb-1">{label}</span>
      <div className="flex gap-2">
        <input readOnly aria-label={label} value={value} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 p-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-800" />
        <button
          type="button"
          onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { alert('Kopieren hat nicht geklappt. Markiere den Text und kopiere ihn von Hand.'); } }}
          className="shrink-0 bg-slate-800 text-white text-xs font-bold px-3 rounded-lg"
        >
          {copied ? '✓' : 'Kopieren'}
        </button>
      </div>
    </div>
  );
}

export default function ClaudeConnection({ workspaceId }: { workspaceId: string }) {
  const [createdAt, setCreatedAt] = useState<string | null | undefined>(undefined);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = doc(db, 'workspaces', workspaceId, 'settings', 'claude');

  useEffect(() => {
    getDoc(doc(db, 'workspaces', workspaceId, 'settings', 'claude'))
      .then((snap) => setCreatedAt(snap.data()?.createdAt || null))
      .catch(() => setCreatedAt(null));
  }, [workspaceId]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch { alert('Hat nicht geklappt. Versuch es nochmals.'); } finally { setBusy(false); }
  };

  const create = () => {
    if (createdAt && !confirm('Neuen Schlüssel erstellen? Der bisherige funktioniert dann nicht mehr.')) return;
    run(async () => {
      const next = createKey(workspaceId);
      const now = new Date().toISOString();
      await setDoc(ref, { keyHash: await hashKey(next), createdAt: now });
      setKey(next);
      setCreatedAt(now);
    });
  };

  const disconnect = () => {
    if (!confirm('Verbindung trennen? Claude kommt dann nicht mehr an Dein Inventar.')) return;
    run(async () => { await deleteDoc(ref); setKey(''); setCreatedAt(null); });
  };

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8">
      <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-1">💬 Mit Claude sprechen</h2>
      <p className="text-sm text-slate-600">Lauf durch die Werkstatt, erzähl in der Claude-App, was wo liegt, und Claude trägt es hier ein. Fragen gehen auch: „Wo ist die Flex?“</p>

      {key && (
        <div className="mt-4 space-y-3">
          <CopyRow label="Adresse" value={`${window.location.origin}/api/claude`} />
          <CopyRow label="API-Schlüssel (wird nur jetzt angezeigt)" value={key} />
          <ol className="text-sm text-slate-700 list-decimal pl-5 space-y-1">
            <li>Am PC <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" className="text-orange-700 underline">claude.ai → Connectors</a> öffnen, „Add custom connector“ wählen.</li>
            <li>Name „ShedSync“ und die Adresse eintragen, weiter.</li>
            <li>Bei der Anmeldung „API key“ wählen, Schlüssel einfügen, als „Authorization: Bearer“ senden.</li>
            <li>In der Claude-App auf dem Handy den Sprachmodus starten und loserzählen.</li>
          </ol>
          <p className="text-xs text-slate-500">Behandle den Schlüssel wie ein Passwort. Wer ihn hat, kann Dein Inventar lesen und ändern.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button type="button" onClick={create} disabled={busy || createdAt === undefined} className="bg-slate-800 text-white text-sm font-bold px-4 py-3 rounded-xl disabled:opacity-50">
          {createdAt ? 'Neuer Schlüssel' : 'Verbindung einrichten'}
        </button>
        {createdAt && <button type="button" onClick={disconnect} disabled={busy} className="text-sm font-bold text-red-700 px-2 py-2">Trennen</button>}
        {createdAt && !key && <span className="text-xs text-slate-500">Schlüssel vom {new Date(createdAt).toLocaleDateString('de-CH')} aktiv</span>}
      </div>
    </div>
  );
}
