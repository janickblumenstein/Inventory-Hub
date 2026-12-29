"use client";

import { useRef, useState } from 'react';
import { AERIAL_CREDIT, AERIAL_RATIO, aerialUrl, type Aerial } from '../lib/places';
import { useBackToClose } from './useBackToClose';

type Hit = { label: string; e: number; n: number };
type Props = { initial?: Aerial | null; onSave: (aerial: Aerial) => Promise<boolean>; onClose: () => void };

const MIN_WIDTH = 20;
const MAX_WIDTH = 600;

async function searchAddress(text: string): Promise<Hit[]> {
  const params = new URLSearchParams({ searchText: text, type: 'locations', origins: 'address', sr: '2056', limit: '6' });
  const res = await fetch(`https://api3.geo.admin.ch/rest/services/api/SearchServer?${params}`);
  if (!res.ok) throw new Error(String(res.status));
  const data = await res.json();
  return (data.results || []).flatMap((r: any) => {
    // Bei diesem Dienst ist x der Nord- und y der Ostwert. In LV95 ist der Ostwert immer der grössere.
    const e = Math.max(r.attrs?.x, r.attrs?.y), n = Math.min(r.attrs?.x, r.attrs?.y);
    return e > 2_400_000 && n > 1_000_000 ? [{ label: String(r.attrs.label || '').replace(/<[^>]*>/g, ''), e, n }] : [];
  });
}

export default function AerialPicker({ initial, onSave, onClose }: Props) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [message, setMessage] = useState('');
  const [view, setView] = useState<Aerial | null>(initial || null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; width: number } | null>(null);
  useBackToClose(true, onClose);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setMessage('');
    setHits([]);
    try {
      const found = await searchAddress(text.trim());
      if (found.length === 1) setView({ e: found[0].e, n: found[0].n, width: 80 });
      else if (found.length > 1) setHits(found);
      else setMessage('Adresse nicht gefunden. Schreib Strasse, Nummer und Ort.');
    } catch {
      setMessage('Die Adresssuche von swisstopo ist gerade nicht erreichbar.');
    } finally {
      setBusy(false);
    }
  };

  const release = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !view) return;
    const metres = view.width / d.width;
    setView({ ...view, e: view.e - (e.clientX - d.x) * metres, n: view.n + (e.clientY - d.y) * metres });
    setOffset({ x: 0, y: 0 });
  };

  const zoom = (factor: number) => view && setView({ ...view, width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, view.width * factor)) });
  const round = 'w-11 h-11 rounded-full bg-white text-slate-900 text-xl font-bold shadow-lg disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900 flex flex-col h-[100dvh] overflow-hidden">
      <div className="px-3 py-2 flex justify-between items-center shrink-0">
        <h2 className="text-white font-bold">🛰️ Luftbild</h2>
        <button type="button" onClick={onClose} aria-label="Schliessen" className="w-10 h-10 text-slate-300 text-lg">✕</button>
      </div>
      <div className="bg-white p-3 shrink-0 max-h-[55%] overflow-y-auto">
        <form onSubmit={search} className="flex gap-2">
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Strasse, Nummer, Ort" aria-label="Adresse" autoComplete="off" enterKeyHint="search" className="flex-1 min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-bold focus:border-orange-500" />
          <button type="submit" disabled={!text.trim() || busy} className="shrink-0 px-4 bg-slate-900 text-white font-bold rounded-xl disabled:opacity-40">{busy ? '…' : 'Suchen'}</button>
        </form>
        <p role="status" className="text-xs text-slate-500 mt-2">{message || (view ? 'Ziehen verschiebt, + und − ändern den Ausschnitt.' : 'Nur Schweiz. Die Adresse geht für die Suche an swisstopo und wird nicht gespeichert, der Bildausschnitt schon.')}</p>
        {hits.length > 0 && (
          <ul className="mt-2 divide-y divide-slate-100">
            {hits.map((h, i) => (
              <li key={i}><button type="button" onClick={() => { setView({ e: h.e, n: h.n, width: 80 }); setHits([]); }} className="w-full text-left py-2.5 text-sm font-medium text-slate-800">{h.label}</button></li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center p-2">
        {view && (
          <div className="relative w-full max-w-2xl overflow-hidden rounded-lg bg-slate-800 touch-none select-none cursor-grab"
            style={{ aspectRatio: AERIAL_RATIO }}
            data-testid="aerial"
            onPointerDown={(e) => { if (!e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, width: e.currentTarget.getBoundingClientRect().width }; }}
            onPointerMove={(e) => { if (drag.current) setOffset({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); }}
            onPointerUp={release}
            onPointerCancel={() => { drag.current = null; setOffset({ x: 0, y: 0 }); }}
          >
            <img src={aerialUrl(view, 900)} alt="Luftbild" draggable={false} onLoad={() => setMessage('')} onError={() => setMessage('Das Luftbild konnte nicht geladen werden.')} className="block w-full h-full pointer-events-none" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }} />
            <span className="absolute bottom-0 right-0 bg-white/80 text-slate-700 text-[10px] px-1.5">{AERIAL_CREDIT}</span>
          </div>
        )}
      </div>
      {view && (
        <div className="p-3 pb-6 flex items-center gap-3 shrink-0">
          <button type="button" aria-label="Näher" disabled={view.width <= MIN_WIDTH} onClick={() => zoom(1 / 1.4)} className={round}>+</button>
          <button type="button" aria-label="Weiter weg" disabled={view.width >= MAX_WIDTH} onClick={() => zoom(1.4)} className={round}>−</button>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); if (await onSave(view)) onClose(); else setBusy(false); }} className="flex-1 bg-orange-600 text-white font-bold py-3 rounded-xl disabled:opacity-50">Ausschnitt übernehmen</button>
        </div>
      )}
    </div>
  );
}
