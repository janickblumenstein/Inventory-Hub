"use client";

import { useState } from 'react';
import { recognizeScene, type AiObject } from '../lib/ai';
import type { CategoryConfig } from '../lib/categories';
import { matchesQuery, normalize } from '../lib/search';
import { useBackToClose } from './useBackToClose';

export type NewLocationItem = {
  name: string;
  quantity: number;
  category: string;
  tags: string[];
  tagX: number | null;
  tagY: number | null;
  stockMode?: 'count' | 'level' | 'none';
  stockLevel?: 'ok';
};

type Suggestion = AiObject & { selected: boolean; known: boolean };

type Props = {
  location: { name: string; imageUrl?: string };
  items: any[];
  categories: CategoryConfig[];
  isUploading: boolean;
  onCapture: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onCreate: (items: NewLocationItem[]) => Promise<boolean>;
  onClose: () => void;
};

export default function PhotoTagging({ location, items, categories, isUploading, onCapture, onCreate, onClose }: Props) {
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [categoryId, setCategoryId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [message, setMessage] = useState('');

  useBackToClose(true, () => {
    if (pending) setPending(null);
    else if (suggestions) setSuggestions(null);
    else onClose();
  });

  const allTags = Array.from(new Set([...categories.flatMap((c) => c.tags), ...items.flatMap((i) => i.tags || [])]));
  const nameSuggestions = name.trim() === '' ? [] : allTags.filter((t) => matchesQuery(t, name) && t !== name.trim()).slice(0, 6);
  const selected = suggestions?.filter((s) => s.selected && s.name.trim()) || [];

  const handleTap = (e: React.MouseEvent<HTMLImageElement>) => {
    if (suggestions || isRecognizing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setPending({ x: ((e.clientX - rect.left) / rect.width) * 100, y: ((e.clientY - rect.top) / rect.height) * 100 });
    setMessage('');
  };

  const save = async (newItems: NewLocationItem[]) => {
    setIsSaving(true);
    const ok = await onCreate(newItems);
    setIsSaving(false);
    return ok;
  };

  const handleSaveOne = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending || isSaving) return;
    const finalName = name.trim() || 'Unbenannt';
    const ok = await save([{
      name: finalName,
      quantity,
      category: categories.find((c) => c.id === categoryId)?.name || '',
      tags: allTags.includes(finalName) ? [finalName] : [],
      tagX: pending.x,
      tagY: pending.y,
    }]);
    if (!ok) return;
    setPending(null);
    setName('');
    setQuantity(1); // Kategorie bleibt für das nächste Item stehen
    setMessage(`✓ ${finalName} erfasst. Tippe aufs nächste.`);
  };

  const handleRecognize = async () => {
    setPending(null);
    setMessage('');
    setIsRecognizing(true);
    try {
      const found = await recognizeScene(location.imageUrl!, { categories: categories.map((c) => c.name), tags: allTags });
      const existing = new Set(items.map((i) => normalize(i.name || '')));
      if (found.length === 0) setMessage('Auf dem Foto wurde nichts sicher erkannt.');
      else setSuggestions(found.map((o) => {
        const known = existing.has(normalize(o.name));
        return { ...o, known, selected: !known };
      }));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setIsRecognizing(false);
    }
  };

  const updateSuggestion = (index: number, change: Partial<Suggestion>) =>
    setSuggestions((prev) => prev && prev.map((s, i) => (i === index ? { ...s, ...change } : s)));

  const saveSuggestions = async (asBox: boolean) => {
    const newItems: NewLocationItem[] = asBox
      ? [{
          name: location.name, quantity: 1, category: '', stockMode: 'none', tagX: null, tagY: null,
          tags: Array.from(new Set(selected.map((s) => s.name.trim()))),
        }]
      : selected.map((s) => ({
          name: s.name.trim(), quantity: s.count, category: s.category, tags: s.tags, tagX: s.x, tagY: s.y,
          ...(s.countable ? { stockMode: 'count' as const } : { stockMode: 'level' as const, stockLevel: 'ok' as const }),
        }));
    if (!(await save(newItems))) return;
    setSuggestions(null);
    setMessage(asBox ? '✓ Als Kiste mit Tags gespeichert.' : `✓ ${newItems.length} Items erfasst.`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900 flex flex-col h-[100dvh] overflow-hidden">
      <div className="px-3 py-2 flex justify-between items-center gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-white font-bold truncate">📸 {location.name}</h2>
          <p className="text-slate-400 text-xs">{items.length} Items erfasst</p>
        </div>
        <button onClick={onClose} className="bg-orange-600 hover:bg-orange-500 text-white px-4 py-2 rounded-lg text-sm font-bold shrink-0">Fertig</button>
      </div>

      {!location.imageUrl ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p className="text-slate-300 mb-6 font-medium max-w-xs">Mach zuerst ein Foto von diesem Ort. Danach tippst Du die Items direkt aufs Bild.</p>
          <label className="bg-orange-600 hover:bg-orange-500 text-white font-bold px-6 py-4 rounded-xl cursor-pointer shadow-lg">
            {isUploading ? 'Lädt…' : '📷 Foto aufnehmen'}
            <input type="file" accept="image/*" capture="environment" onChange={onCapture} className="hidden" disabled={isUploading} />
          </label>
        </div>
      ) : (
        <>
          {/* Die Eingabe steht über dem Bild: unten läge sie hinter der Bildschirmtastatur. */}
          <div className="bg-white shrink-0 p-3 max-h-[55%] overflow-y-auto">
            {pending ? (
              <form onSubmit={handleSaveOne} className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Was liegt hier?"
                    autoFocus
                    autoComplete="off"
                    enterKeyHint="done"
                    className="flex-1 min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-bold focus:border-orange-500"
                  />
                  <button type="submit" disabled={isSaving} className="shrink-0 px-4 bg-slate-900 text-white font-bold rounded-xl disabled:opacity-50">
                    {isSaving ? '…' : '✓ Erfassen'}
                  </button>
                </div>
                {nameSuggestions.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto">
                    {nameSuggestions.map((t) => (
                      <button key={t} type="button" onClick={() => setName(t)} className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">{t}</button>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5 overflow-x-auto">
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(categoryId === cat.id ? '' : cat.id)}
                      className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-xs font-bold ${categoryId === cat.id ? 'bg-orange-50 border-orange-500 text-orange-900' : 'bg-white border-slate-200 text-slate-600'}`}
                    >
                      {cat.icon} {cat.name}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label="Weniger" onClick={() => setQuantity(Math.max(1, quantity - 1))} className="w-9 h-9 bg-slate-100 border border-slate-200 rounded-md text-slate-700 font-bold">−</button>
                    <span className="w-9 text-center font-bold text-slate-800">{quantity}</span>
                    <button type="button" aria-label="Mehr" onClick={() => setQuantity(quantity + 1)} className="w-9 h-9 bg-slate-100 border border-slate-200 rounded-md text-slate-700 font-bold">+</button>
                  </div>
                  <span className="text-[11px] text-slate-500 text-right">{categoryId ? 'Wird einsortiert' : 'Ohne Kategorie: Inbox'}</span>
                  <button type="button" onClick={() => { setPending(null); setName(''); }} className="text-sm text-slate-600 font-bold px-2 py-2">Abbrechen</button>
                </div>
              </form>
            ) : suggestions ? (
              <div>
                <p className="text-sm font-bold text-slate-800 mb-2">Erkannt. Stimmt das so?</p>
                <ul className="space-y-1.5">
                  {suggestions.map((s, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <input type="checkbox" aria-label={`${s.name} übernehmen`} checked={s.selected} onChange={(e) => updateSuggestion(i, { selected: e.target.checked })} className="w-5 h-5 shrink-0 accent-orange-600" />
                      <span className="w-5 text-xs font-bold text-slate-500 shrink-0 text-right">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <input type="text" aria-label="Bezeichnung" value={s.name} onChange={(e) => updateSuggestion(i, { name: e.target.value })} className="w-full min-w-0 px-2 py-1.5 border border-slate-200 rounded-lg text-sm font-bold text-slate-900 bg-white" />
                        <p className="text-[11px] text-slate-500 truncate px-1">{s.known ? 'schon erfasst · ' : ''}{s.category || 'ohne Kategorie'}{s.countable ? ` · ${s.count}x` : ' · Füllstand'}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="grid grid-cols-2 gap-2 mt-3 sticky bottom-0 bg-white pt-1">
                  <button type="button" disabled={isSaving || selected.length === 0} onClick={() => saveSuggestions(false)} className="bg-slate-900 text-white text-sm font-bold py-3 rounded-xl disabled:opacity-40">{selected.length} Items anlegen</button>
                  <button type="button" disabled={isSaving || selected.length === 0} onClick={() => saveSuggestions(true)} className="bg-slate-100 text-slate-800 text-sm font-bold py-3 rounded-xl disabled:opacity-40">Eine Kiste mit Tags</button>
                  <button type="button" onClick={() => setSuggestions(null)} className="col-span-2 text-sm text-slate-600 font-bold py-1">Verwerfen</button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p role="status" className="text-sm font-bold text-slate-700">{isRecognizing ? 'Foto wird ausgewertet, das dauert einige Sekunden…' : message || 'Tippe auf einen Gegenstand im Foto.'}</p>
                <button type="button" onClick={handleRecognize} disabled={isRecognizing} className="shrink-0 bg-orange-50 border border-orange-300 text-orange-800 text-sm font-bold px-3 py-2 rounded-lg disabled:opacity-50">
                  {isRecognizing ? '…' : '✨ Erkennen'}
                </button>
              </div>
            )}
          </div>

          {/* container-type: size erlaubt cqw/cqh, so passt jedes Bildformat exakt in den Rest. */}
          <div className="flex-1 min-h-0 m-2 flex items-center justify-center overflow-hidden [container-type:size]">
            <div className="relative">
              <img src={location.imageUrl} alt={location.name} onClick={handleTap} draggable={false} className="block max-w-[100cqw] max-h-[100cqh] cursor-crosshair rounded" />
              {!suggestions && items.filter((i) => i.tagX != null).map((i) => (
                <div key={i.id} className="absolute w-4 h-4 bg-green-500 rounded-full border-2 border-white shadow -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${i.tagX}%`, top: `${i.tagY}%` }} />
              ))}
              {suggestions?.map((s, i) => (
                <div key={i} className={`absolute w-6 h-6 rounded-full border-2 border-white shadow text-white text-[11px] font-bold flex items-center justify-center -translate-x-1/2 -translate-y-1/2 pointer-events-none ${s.selected ? 'bg-orange-600' : 'bg-slate-500'}`} style={{ left: `${s.x}%`, top: `${s.y}%` }}>{i + 1}</div>
              ))}
              {pending && (
                <div data-testid="pending-marker" className="absolute w-6 h-6 bg-orange-500 rounded-full border-2 border-white shadow-lg ring-4 ring-orange-500/40 -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${pending.x}%`, top: `${pending.y}%` }} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
