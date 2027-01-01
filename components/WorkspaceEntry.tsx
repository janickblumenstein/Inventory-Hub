"use client";

import { useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';

export default function WorkspaceEntry({ scanned = false }: { scanned?: boolean }) {
  const { setWorkspaceId } = useWorkspace();
  const [loginInput, setLoginInput] = useState('');

  const enter = (e: React.FormEvent) => {
    e.preventDefault();
    const id = loginInput.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (id) setWorkspaceId(id);
  };

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4">
      <div className="bg-white p-8 rounded-2xl shadow-2xl max-w-md w-full text-center">
        <div className="flex justify-center mb-6">
          <svg className="w-16 h-16 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
          </svg>
        </div>
        <h1 className="text-3xl font-black text-slate-900 mb-2">Shed<span className="text-orange-500">Sync</span></h1>
        <p className="text-slate-500 mb-8 font-medium">
          {scanned ? 'Dieser Browser kennt Deine Werkstatt noch nicht. Gib ihren Namen einmal ein, dann öffnet sich die Seite.' : 'Welche Werkstatt möchtest du betreten?'}
        </p>
        <form onSubmit={enter}>
          <input
            type="text"
            aria-label="Name der Werkstatt"
            placeholder="Workspace-ID (z.B. meine-werkstatt)"
            autoCapitalize="none"
            value={loginInput}
            onChange={(e) => setLoginInput(e.target.value)}
            className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl text-center text-lg font-bold text-slate-900 outline-none focus:border-orange-500 mb-4"
            required
          />
          <button type="submit" className="w-full bg-orange-600 hover:bg-orange-500 text-white font-bold py-4 rounded-xl shadow-lg shadow-orange-200/50 transition text-lg">
            Eintreten
          </button>
        </form>
        <p className="text-xs text-slate-500 mt-6">
          {scanned ? 'Er steht in der App in den Einstellungen und muss genau stimmen.' : 'Gib eine neue ID ein, um eine leere Werkstatt zu gründen.'}
        </p>
      </div>
    </div>
  );
}
