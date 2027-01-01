"use client";

import { dueEntries, rhythmOf, rhythmText, shoppingKey, sinceText, type ShoppingLog } from '../lib/shopping';

const CHOICES = [7, 14, 21, 28, 42, 60, 90, 180];

type Props = {
  log: ShoppingLog;
  listed: string[];
  onAdd: (names: string[]) => void;
  onRhythm: (key: string, days: number | null) => void;
};

// Vorschläge für den nächsten Einkauf. Den Rhythmus bestimmt die KI, von Hand lässt er sich übersteuern.
export default function ShoppingRhythm({ log, listed, onAdd, onRhythm }: Props) {
  const due = dueEntries(log, new Set(listed.map(shoppingKey)));
  const entries = Object.entries(log).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'de'));
  if (entries.length === 0) return null;

  return (
    <section className="bg-white border border-slate-200 rounded-xl shadow-sm p-4 mb-4">
      {due.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-bold text-slate-800">Wohl wieder nötig</h2>
            {due.length > 1 && <button type="button" onClick={() => onAdd(due.map((d) => d.name))} className="text-sm font-bold text-orange-700 py-2">Alle auf die Liste</button>}
          </div>
          <ul className="divide-y divide-slate-100 mb-3">
            {due.map((d) => (
              <li key={d.key} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block font-bold text-slate-900 break-words">{d.name}</span>
                  <span className="block text-sm text-slate-500">zuletzt {sinceText(d.since)}, sonst {rhythmText(d.rhythm)}</span>
                </span>
                <button type="button" aria-label={`${d.name} auf die Liste`} onClick={() => onAdd([d.name])} className="shrink-0 bg-slate-800 text-white text-sm font-bold px-4 py-2 rounded-lg">+ Liste</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <details>
        <summary className="text-sm font-bold text-slate-600 cursor-pointer py-1">Einkaufsrhythmus ändern</summary>
        <p className="mt-2 text-sm text-slate-500">Bei „Automatisch“ bestimmt ihn die KI aus Euren Einkäufen.</p>
        <ul className="mt-2 divide-y divide-slate-100">
          {entries.map(([key, entry]) => {
            const manual = entry.rhythmBy === 'hand' ? entry.rhythm! : null;
            const auto = manual === null ? rhythmOf(entry) : null;
            const choices = manual && !CHOICES.includes(manual) ? [...CHOICES, manual].sort((a, b) => a - b) : CHOICES;
            return (
              <li key={key} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 text-sm text-slate-800 break-words">{entry.name}</span>
                <select
                  aria-label={`Rhythmus für ${entry.name}`}
                  value={manual ?? 'auto'}
                  onChange={(e) => onRhythm(key, e.target.value === 'auto' ? null : Number(e.target.value))}
                  className="shrink-0 max-w-[60%] p-2 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-800"
                >
                  <option value="auto">Automatisch{auto ? ` (${rhythmText(auto)})` : ''}</option>
                  {choices.map((d) => <option key={d} value={d}>{rhythmText(d)}</option>)}
                  <option value={0}>nie vorschlagen</option>
                </select>
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
