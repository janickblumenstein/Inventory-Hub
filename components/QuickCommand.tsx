"use client";

import { useMemo, useState } from 'react';
import { parseCommand, takeAmount, type QuickAction } from '../lib/quickCommand';
import { itemSearchText, matchesQuery } from '../lib/search';
import { getStockMode, updateForLevel, updateForQuantity } from '../lib/stock';
import { useBackToClose } from './useBackToClose';

export type QuickChange =
  | { kind: 'update'; item: any; update: Record<string, unknown>; delta?: number; bought?: boolean }
  | { kind: 'remove'; item: any }
  | { kind: 'create'; name: string };

type Props = {
  items: any[];
  onApply: (changes: QuickChange[]) => Promise<boolean>;
  onSearch: (query: string) => void;
  onClose: () => void;
};

const NEW = 'new';

function findCandidates(action: QuickAction, items: any[]): any[] {
  const query = takeAmount(action.subject).rest;
  const hits = items.filter((i) => matchesQuery(itemSearchText(i), query));
  // Treffer im Namen sind wahrscheinlicher gemeint als solche nur über Tags
  return hits.sort((a, b) => Number(matchesQuery(b.name || '', query)) - Number(matchesQuery(a.name || '', query))).slice(0, 5);
}

function toChange(action: QuickAction, item: any | null): QuickChange | null {
  if (action.type === 'find') return null;
  if (!item) return action.type === 'list' ? { kind: 'create', name: action.subject } : null;
  if (action.type === 'list') return { kind: 'update', item, update: { onShoppingList: true } };
  if (item.shoppingOnly) {
    if (action.type === 'bought') return { kind: 'remove', item };
    return { kind: 'update', item, update: { onShoppingList: true } };
  }
  const mode = getStockMode(item);
  if (action.type === 'level') {
    if (mode === 'level') return { kind: 'update', item, update: updateForLevel(item, action.level) };
    if (mode === 'count' && action.level === 'empty') {
      return { kind: 'update', item, update: { quantity: 0, onShoppingList: true }, delta: -(Number(item.quantity) || 0) };
    }
    return { kind: 'update', item, update: { onShoppingList: action.level !== 'full' } };
  }
  if (action.type === 'bought') {
    if (mode === 'level') return { kind: 'update', item, update: { ...updateForLevel(item, 'full'), onShoppingList: false }, bought: true };
    if (mode === 'none') return { kind: 'update', item, update: { onShoppingList: false }, bought: true };
    const amount = action.amount ?? 1;
    return { kind: 'update', item, update: { quantity: (Number(item.quantity) || 0) + amount, onShoppingList: false }, delta: amount, bought: true };
  }
  if (mode !== 'count') return null;
  const quantity = Math.max(0, (Number(item.quantity) || 0) - action.amount);
  return { kind: 'update', item, update: updateForQuantity(item, quantity), delta: quantity - (Number(item.quantity) || 0) };
}

function describe(action: QuickAction, change: QuickChange | null): string {
  if (!change) return action.type === 'used' ? 'Bei diesem Item wird keine Menge gezählt' : 'Nicht im Inventar gefunden';
  if (change.kind === 'create') return 'Neu auf die Einkaufsliste';
  if (change.kind === 'remove') return 'Gekauft, von der Einkaufsliste nehmen';
  const parts: string[] = [];
  if (change.update.quantity !== undefined) parts.push(`Menge ${change.item.quantity ?? 0} → ${change.update.quantity}`);
  if (change.update.stockLevel) parts.push({ full: 'Füllstand Voll', low: 'Füllstand Knapp', empty: 'Füllstand Leer' }[change.update.stockLevel as string] || '');
  if (change.update.onShoppingList === true) parts.push(change.item.onShoppingList ? 'steht schon auf der Einkaufsliste' : 'auf die Einkaufsliste');
  if (change.update.onShoppingList === false && change.item.onShoppingList) parts.push('von der Einkaufsliste nehmen');
  return parts.join(', ') || 'Keine Änderung nötig';
}

export default function QuickCommand({ items, onApply, onSearch, onClose }: Props) {
  const [text, setText] = useState('');
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [isApplying, setIsApplying] = useState(false);

  useBackToClose(true, onClose);

  const rows = useMemo(() => parseCommand(text).map((action, index) => {
    const key = `${index}|${action.type}|${action.subject}`;
    const candidates = findCandidates(action, items);
    // Bei mehreren Treffern nichts raten: für die Einkaufsliste gilt dann der Wortlaut.
    const automatic = candidates.length === 1 ? candidates[0].id : action.type === 'list' ? NEW : '';
    const choice = choices[key] ?? automatic;
    const item = candidates.find((c) => c.id === choice) || null;
    const undecided = action.type !== 'find' && choice === '' && candidates.length > 1;
    return { key, action, candidates, choice, undecided, change: undecided ? null : toChange(action, item) };
  }), [text, items, choices]);

  const find = rows.length === 1 && rows[0].action.type === 'find' ? rows[0].action.subject : null;
  const changes = rows.map((r) => r.change).filter((c): c is QuickChange => c !== null);
  const canApply = changes.length > 0 && !rows.some((r) => r.undecided);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (find) { onSearch(find); onClose(); return; }
    if (!canApply || isApplying) return;
    setIsApplying(true);
    if (await onApply(changes)) onClose();
    else setIsApplying(false);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 print:hidden" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Zuruf"
        className="bg-white w-full max-w-xl mx-auto p-4 sm:mt-10 sm:rounded-2xl shadow-2xl max-h-[100dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-bold text-slate-800">🎤 Zuruf</h2>
          <button type="button" onClick={onClose} aria-label="Schliessen" className="w-10 h-10 -mr-2 text-slate-500 text-lg">✕</button>
        </div>
        <input
          type="text"
          value={text}
          onChange={(e) => { setText(e.target.value); setChoices({}); }}
          placeholder="z.B. Schrauben auf die Einkaufsliste"
          autoFocus
          autoComplete="off"
          enterKeyHint="done"
          className="w-full min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-bold focus:border-orange-500"
        />

        {rows.length === 0 ? (
          <div className="mt-3 text-sm text-slate-500">
            <p className="mb-2">Zum Sprechen das Mikrofon auf der Tastatur antippen. Das versteht die App:</p>
            <ul className="space-y-1">
              {['Schrauben und Leim auf die Einkaufsliste', 'Holzleim ist leer', 'Drei Dübel verbraucht', '5 Dübel gekauft', 'Wo ist die Flex?'].map((t) => (
                <li key={t}>
                  <button type="button" onClick={() => setText(t)} className="text-left text-slate-700 underline decoration-dotted underline-offset-4 py-1">{t}</button>
                </li>
              ))}
            </ul>
          </div>
        ) : find ? (
          <button type="submit" className="mt-3 w-full bg-slate-900 text-white font-bold py-3 rounded-xl">„{find}“ suchen</button>
        ) : (
          <>
            <ul className="mt-3 space-y-2">
              {rows.map((row) => (
                <li key={row.key} className="border border-slate-200 rounded-xl p-3">
                  <p className="font-bold text-slate-800 break-words">
                    {row.change && row.change.kind !== 'create' ? row.change.item.name : row.action.subject}
                  </p>
                  <p className="text-sm text-slate-500">{row.undecided ? 'Welches meinst Du?' : describe(row.action, row.change)}</p>
                  {(row.candidates.length > 1 || (row.candidates.length === 1 && row.action.type === 'list')) && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {[...row.candidates.map((c) => ({ id: c.id, label: c.name })), ...(row.action.type === 'list' ? [{ id: NEW, label: `Nur „${row.action.subject}“ notieren` }] : [])].map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setChoices({ ...choices, [row.key]: o.id })}
                          className={`max-w-full truncate px-2.5 py-1.5 rounded-lg text-xs font-bold border ${row.choice === o.id ? 'bg-orange-50 border-orange-500 text-orange-900' : 'bg-white border-slate-200 text-slate-600'}`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <button type="submit" disabled={!canApply || isApplying} className="mt-3 w-full bg-orange-600 text-white font-bold py-3 rounded-xl disabled:opacity-40">
              {isApplying ? 'Speichert…' : 'Übernehmen'}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
