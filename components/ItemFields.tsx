"use client";

import { useState } from 'react';
import { attributeOptions, type CategoryConfig } from '../lib/categories';
import { STOCK_LEVELS, STOCK_LEVEL_ORDER, updateForLevel, updateForQuantity, type StockLevel, type StockMode } from '../lib/stock';

const LABEL = 'block text-[11px] font-bold text-slate-500 uppercase mb-1';
const INPUT = 'w-full min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none focus:border-orange-500';

export type StockValue = { mode: StockMode; level: StockLevel; quantity: string; minQuantity: string };
export const EMPTY_STOCK: StockValue = { mode: 'count', level: 'ok', quantity: '1', minQuantity: '' };

// Formularwerte -> Datenbankfelder, inklusive automatischer Einkaufsliste
export function stockToFields(v: StockValue, onShoppingList: boolean) {
  const quantity = Math.max(0, Number(v.quantity) || 0);
  const minQuantity = v.mode !== 'count' || v.minQuantity === '' ? null : Math.max(0, Number(v.minQuantity) || 0);
  const base = { onShoppingList, quantity, minQuantity, stockMode: v.mode, stockLevel: v.level };
  if (v.mode === 'level') return { ...base, ...(v.level === 'full' ? {} : updateForLevel(base, v.level)) };
  if (v.mode === 'count') return { ...base, ...updateForQuantity(base, quantity) };
  return base;
}

export function StockFields({ value, onChange }: { value: StockValue; onChange: (v: StockValue) => void }) {
  const options: { mode: StockMode; icon: string; label: string; hint: string }[] = [
    { mode: 'count', icon: '🔢', label: 'Menge zählen', hint: 'z.B. Werkzeug' },
    { mode: 'level', icon: '📊', label: 'Füllstand', hint: 'z.B. Schrauben' },
    { mode: 'none', icon: '🧰', label: 'Ohne Bestand', hint: 'Kiste mit Tags' },
  ];
  return (
    <div>
      <span className={LABEL}>Bestand</span>
      <div className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <button
            key={o.mode}
            type="button"
            aria-pressed={value.mode === o.mode}
            onClick={() => onChange({ ...value, mode: o.mode })}
            className={`p-2 rounded-xl border flex flex-col items-center gap-0.5 transition ${value.mode === o.mode ? 'bg-orange-50 border-orange-500 text-orange-900' : 'bg-white border-slate-200 text-slate-600'}`}
          >
            <span className="text-xl">{o.icon}</span>
            <span className="text-[11px] font-bold leading-tight">{o.label}</span>
            <span className="text-[10px] text-slate-500">{o.hint}</span>
          </button>
        ))}
      </div>
      {value.mode === 'level' && (
        <div className="mt-3">
          <LevelButtons value={value.level} onChange={(level) => onChange({ ...value, level })} />
          <p className="text-[11px] text-slate-500 mt-1.5">Bei „Knapp“ und „Leer“ kommt das Item auf die Einkaufsliste.</p>
        </div>
      )}
      {value.mode === 'count' && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label>
            <span className={LABEL}>Menge</span>
            <input type="number" inputMode="numeric" min="0" value={value.quantity} onChange={(e) => onChange({ ...value, quantity: e.target.value })} className={INPUT + ' font-bold'} />
          </label>
          <label>
            <span className={LABEL}>Nachkaufen ab</span>
            <input type="number" inputMode="numeric" min="0" placeholder="–" value={value.minQuantity} onChange={(e) => onChange({ ...value, minQuantity: e.target.value })} className={INPUT + ' font-bold placeholder-slate-400'} />
          </label>
        </div>
      )}
    </div>
  );
}

export function LevelButtons({ value, onChange, disabled }: { value: StockLevel; onChange: (l: StockLevel) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 min-[440px]:grid-cols-4 gap-2">
      {STOCK_LEVEL_ORDER.map((level) => (
        <button
          key={level}
          type="button"
          disabled={disabled}
          aria-pressed={value === level}
          onClick={() => onChange(level)}
          className={`py-3 rounded-xl border-2 font-bold text-xs transition flex items-center justify-center gap-1.5 ${value === level ? STOCK_LEVELS[level].badge : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'}`}
        >
          <span>{STOCK_LEVELS[level].emoji}</span>
          {STOCK_LEVELS[level].label}
        </button>
      ))}
    </div>
  );
}

type CategoryTagsProps = {
  categories: CategoryConfig[];
  categoryId: string;
  tags: string[];
  attributes: Record<string, string>;
  onCategory: (cat: CategoryConfig | null) => void;
  onTags: (tags: string[]) => void;
  onAttributes: (a: Record<string, string>) => void;
};

export function CategoryTags({ categories, categoryId, tags, attributes, onCategory, onTags, onAttributes }: CategoryTagsProps) {
  const [input, setInput] = useState('');
  const active = categories.find((c) => c.id === categoryId);
  const offered = active?.tags || [];
  const known = Array.from(new Set(categories.flatMap((c) => c.tags))).sort();
  const add = () => {
    const tag = input.trim();
    if (tag && !tags.includes(tag)) onTags([...tags, tag]);
    setInput('');
  };
  return (
    <div className="space-y-4">
      <div>
        <span className={LABEL}>Kategorie</span>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={cat.id === categoryId}
              onClick={() => onCategory(cat.id === categoryId ? null : cat)}
              className={`min-w-0 p-2 rounded-xl border flex flex-col items-center gap-1 transition ${cat.id === categoryId ? 'bg-orange-50 border-orange-500 text-orange-900' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              <span className="text-2xl">{cat.icon}</span>
              <span className="text-[10px] font-bold text-center leading-tight w-full break-words">{cat.name.replaceAll('/', '/\u200b')}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className={LABEL}>Tags</span>
        <div className="flex flex-wrap gap-2 items-center">
          {[...tags.filter((t) => !offered.includes(t)), ...offered].map((tag) => {
            const on = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() => onTags(on ? tags.filter((t) => t !== tag) : [...tags, tag])}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${on ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
              >
                {on ? '✓ ' : ''}{tag}
              </button>
            );
          })}
          <input
            type="text"
            list="known-tags"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            onBlur={add}
            placeholder="+ Eigenes Tag"
            className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white text-slate-900 placeholder-slate-500 outline-none w-32 focus:border-orange-500"
          />
          <datalist id="known-tags">{known.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
      </div>
      {active && active.attributes.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {active.attributes.map((attr) => (
            <AttributeField key={attr} name={attr} value={attributes[attr] || ''} onChange={(v) => onAttributes({ ...attributes, [attr]: v })} />
          ))}
        </div>
      )}
    </div>
  );
}

const OTHER = '__other__';

function AttributeField({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  const [other, setOther] = useState(false);
  const options = attributeOptions(name);
  if (!options) {
    return (
      <label>
        <span className={LABEL}>{name}</span>
        <input type="text" value={value} onChange={(e) => onChange(e.target.value)} className={INPUT + ' text-sm'} />
      </label>
    );
  }
  // Bereits erfasste Werte ausserhalb der Liste bleiben sichtbar und bearbeitbar.
  const custom = other || (value !== '' && !options.includes(value));
  return (
    <div>
      <label>
        <span className={LABEL}>{name}</span>
        <select
          value={custom ? OTHER : value}
          onChange={(e) => {
            const isOther = e.target.value === OTHER;
            setOther(isOther);
            onChange(isOther ? '' : e.target.value);
          }}
          className={INPUT + ' text-sm'}
        >
          <option value="">– keine Angabe –</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value={OTHER}>Andere …</option>
        </select>
      </label>
      {custom && (
        <input
          type="text"
          aria-label={`${name}: eigener Wert`}
          placeholder="Eigener Wert"
          value={value}
          onChange={(e) => { setOther(true); onChange(e.target.value); }}
          className={INPUT + ' text-sm mt-2'}
        />
      )}
    </div>
  );
}

export function LocationSelect({ locations, value, onChange }: { locations: any[]; value: string; onChange: (id: string) => void }) {
  const rows: { id: string; label: string }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    locations.filter((l) => (l.parentId || null) === parentId)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      .forEach((l) => {
        rows.push({ id: l.id, label: '\u00A0\u00A0\u00A0'.repeat(depth) + (depth > 0 ? '↳ ' : '') + l.name });
        walk(l.id, depth + 1);
      });
  };
  walk(null, 0);
  return (
    <label className="block">
      <span className={LABEL}>Lagerort</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT + ' font-medium'}>
        <option value="">– kein Ort –</option>
        {rows.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
    </label>
  );
}
