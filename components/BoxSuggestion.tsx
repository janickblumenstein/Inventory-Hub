"use client";

import { useEffect, useState } from 'react';
import { collection, doc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { CategoryConfig } from '../lib/categories';
import { getStockMode, isLowStock } from '../lib/stock';
import { useBackToClose } from './useBackToClose';

const MIN_ITEMS = 8;

// Nur Einträge ohne Angaben, die beim Zusammenfassen verloren gingen.
const isSmallStuff = (i: any) =>
  getStockMode(i) !== 'none' && !i.imageUrl && !i.price && !i.purchaseDate && !i.receiptUrl && !i.ean && !i.productUrl && !i.spotNote
  && !i.onShoppingList && i.minQuantity == null && !isLowStock(i)
  && !Object.values(i.attributes || {}).some(Boolean)
  && (getStockMode(i) === 'level' || (Number(i.quantity) || 0) <= 1);

type Props = { workspaceId: string; location: { id: string; name: string }; items: any[]; categories: CategoryConfig[]; onMerged: () => void };

export default function BoxSuggestion({ workspaceId, location, items, categories, onMerged }: Props) {
  const dismissKey = `shedsync_no_box_${location.id}`;
  const [dismissed, setDismissed] = useState(true);
  const [choice, setChoice] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  // Verleihbare Kategorien enthalten Werkzeug, das man einzeln wiederfinden will.
  const isTool = (i: any) => categories.find((c) => c.name === i.category)?.lendable ?? false;
  const small = items.filter((i) => isSmallStuff(i) && !isTool(i));

  useEffect(() => { try { setDismissed(!!localStorage.getItem(dismissKey)); } catch { setDismissed(false); } }, [dismissKey]);
  useBackToClose(choice !== null, () => setChoice(null));

  if (dismissed || small.length < MIN_ITEMS) return null;

  const open = async () => {
    setBusy(true);
    try {
      const loans = await getDocs(query(collection(db, 'workspaces', workspaceId, 'loans'), where('status', '==', 'active')));
      const lent = new Set(loans.docs.map((d) => d.data().itemId));
      const free = small.filter((i) => !lent.has(i.id));
      setChoice(free);
      setSelected(new Set(free.map((i) => i.id)));
      setName(`${location.name} Kleinteile`);
    } catch {
      alert('Laden hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  };

  const merge = async () => {
    const chosen = choice!.filter((i) => selected.has(i.id));
    if (chosen.length < 2 || !name.trim() || busy) return;
    setBusy(true);
    try {
      const votes = new Map<string, number>();
      chosen.forEach((i) => { if (i.category) votes.set(i.category, (votes.get(i.category) || 0) + 1); });
      const batch = writeBatch(db);
      const col = collection(db, 'workspaces', workspaceId, 'items');
      batch.set(doc(col), {
        name: name.trim(), stockMode: 'none', quantity: 1, locationId: location.id, tagX: null, tagY: null,
        category: [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
        tags: Array.from(new Set(chosen.flatMap((i) => [i.name, ...(i.tags || [])]).filter(Boolean))),
        createdAt: new Date().toISOString(),
      });
      chosen.forEach((i) => batch.delete(doc(col, i.id)));
      await batch.commit();
      setChoice(null);
      onMerged();
    } catch {
      alert('Zusammenfassen hat nicht geklappt. Es wurde nichts geändert.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
      <p className="text-sm text-blue-950"><b>{small.length} Kleinteile einzeln erfasst.</b> Als eine Kiste mit Tags findest Du sie weiterhin über die Suche, die Liste wird aber kürzer.</p>
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={open} disabled={busy} className="bg-blue-700 text-white text-sm font-bold px-3 py-2 rounded-lg disabled:opacity-50">Zusammenfassen…</button>
        <button type="button" onClick={() => { try { localStorage.setItem(dismissKey, '1'); } catch { /* egal */ } setDismissed(true); }} className="text-blue-900 text-sm font-bold px-3 py-2">Nicht hier</button>
      </div>
      {choice && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-start sm:items-center justify-center" onClick={() => setChoice(null)}>
          <div role="dialog" aria-label="Kleinteile zusammenfassen" onClick={(e) => e.stopPropagation()} className="bg-white w-full max-w-md max-h-[100dvh] flex flex-col p-4 sm:rounded-2xl">
            <h2 className="font-bold text-slate-800 mb-2">In eine Kiste zusammenfassen</h2>
            <input type="text" aria-label="Name der Kiste" value={name} onChange={(e) => setName(e.target.value)} className="w-full min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 font-bold outline-none focus:border-orange-500" />
            <ul className="overflow-y-auto my-3 divide-y divide-slate-100">
              {choice.map((i) => (
                <li key={i.id}>
                  <label className="flex items-center gap-3 py-2 text-sm text-slate-800">
                    <input type="checkbox" checked={selected.has(i.id)} onChange={() => setSelected((prev) => { const next = new Set(prev); if (!next.delete(i.id)) next.add(i.id); return next; })} className="w-5 h-5 accent-orange-600" />
                    {i.name}
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-600 mb-3">Die gewählten Items werden gelöscht und als Tags der Kiste weitergeführt. Schon geklebte QR-Etiketten dieser Items führen danach ins Leere.</p>
            <div className="flex gap-2">
              <button type="button" onClick={merge} disabled={selected.size < 2 || !name.trim() || busy} className="flex-1 bg-slate-900 text-white font-bold py-3 rounded-xl disabled:opacity-40">{selected.size} zusammenfassen</button>
              <button type="button" onClick={() => setChoice(null)} className="px-4 text-slate-600 font-bold">Abbrechen</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
