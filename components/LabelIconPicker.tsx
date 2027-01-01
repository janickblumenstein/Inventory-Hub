"use client";

import { useState } from 'react';
import { findIcons, iconUrl, loadIcon } from '../lib/labelIcons';
import { svgDataUrl, type LabelIcon } from '../lib/labelText';

type Props = {
  value: LabelIcon | null;
  item: { name: string; tags: string[]; category: string };
  onChange: (icon: LabelIcon) => void;
};

const BUTTON = 'shrink-0 bg-white border border-slate-300 text-slate-700 text-xs font-bold px-3 py-2.5 rounded-xl hover:bg-slate-50 disabled:opacity-40';

export default function LabelIconPicker({ value, item, onChange }: Props) {
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try { await job(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  };
  const search = () => run(async () => {
    const wanted = term.trim();
    const [result] = await findIcons([wanted ? { name: wanted, tags: [], category: '' } : item]);
    const icons = result?.candidates || [];
    setFound([...new Set([result?.icon, ...icons])].filter((i): i is string => !!i).slice(0, 24));
    if (icons.length === 0) setMessage('Kein Symbol gefunden. Versuch ein anderes Wort.');
  });
  const choose = (icon: string) => run(async () => {
    onChange(await loadIcon(icon, item.name, false));
    setFound([]);
  });

  return (
    <div>
      <span className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Symbol auf dem Etikett</span>
      <div className="flex gap-2 items-center">
        <div className="w-11 h-11 shrink-0 border border-slate-200 rounded-xl flex items-center justify-center text-slate-400 text-xs">
          {value?.svg ? <img src={svgDataUrl(value.svg)} alt="Gewähltes Symbol" className="w-8 h-8" /> : '–'}
        </div>
        <input
          type="text"
          aria-label="Symbol suchen"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!busy) search(); } }}
          placeholder="z.B. Zelt"
          className="flex-1 min-w-0 p-2.5 border border-slate-300 rounded-xl bg-white text-slate-900 text-sm outline-none focus:border-orange-500"
        />
        <button type="button" onClick={search} disabled={busy} className={BUTTON}>{busy ? '…' : 'Suchen'}</button>
        {value?.svg && <button type="button" onClick={() => onChange({ icon: '', svg: '', name: item.name, auto: false })} className={BUTTON}>Ohne</button>}
      </div>
      {found.length > 0 && (
        <div className="grid grid-cols-6 sm:grid-cols-8 gap-2 mt-2">
          {found.map((icon) => (
            <button key={icon} type="button" onClick={() => choose(icon)} disabled={busy} aria-label={icon} title={icon} className="aspect-square border border-slate-200 rounded-lg flex items-center justify-center hover:bg-slate-50">
              <img src={iconUrl(icon)} alt="" className="w-7 h-7" />
            </button>
          ))}
        </div>
      )}
      {message && <p role="status" className="text-xs text-slate-600 mt-2">{message}</p>}
    </div>
  );
}
