"use client";

import { useRef, useState } from 'react';
import { isPlaced, NOT_PLACED, type Place, type Rect, type Surface } from '../lib/places';
import { PlanBackground } from './PlaceMap';
import { useBackToClose } from './useBackToClose';

type Position = Partial<Pick<Place, 'mapX' | 'mapY' | 'planRect'>>;
type Props = {
  title: string;
  imageUrl?: string;
  surface: Surface;
  places: Place[];
  // Orte, die man von anderswo hierher holen kann (ohne sich selbst und die eigenen Eltern)
  movable: Place[];
  onUpdate: (id: string, change: Partial<Place>) => Promise<boolean>;
  onCreate: (name: string, position: Position) => Promise<boolean>;
  onAdopt: (id: string, position: Position) => Promise<boolean>;
  onClose: () => void;
};

type Drag =
  | { kind: 'draw'; startX: number; startY: number }
  | { kind: 'move'; id: string; dx: number; dy: number; moved: boolean }
  | { kind: 'resize'; id: string };

const STEP = 100 / 24;
const MIN = STEP * 2;
const snap = (v: number) => Math.round(v / STEP) * STEP;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export default function PlaceMapEditor({ title, imageUrl, surface, places, movable, onUpdate, onCreate, onAdopt, onClose }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [asking, setAsking] = useState<Position | null>(null);
  const [live, setLive] = useState<{ id: string; position: Position } | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const selected = places.find((p) => p.id === selectedId) || null;
  const unplaced = places.filter((p) => !isPlaced(p, surface));
  const rectOf = (p: Place) => (live?.id === p.id && live.position.planRect) || p.planRect!;
  const pointOf = (p: Place) => (live?.id === p.id && live.position.mapX != null ? { x: live.position.mapX, y: live.position.mapY! } : { x: p.mapX!, y: p.mapY! });

  const cancelAsking = () => { setAsking(null); setDraft(null); setName(''); };
  useBackToClose(true, () => {
    if (asking) cancelAsking();
    else if (selectedId) setSelectedId(null);
    else onClose();
  });

  const locate = (e: React.PointerEvent) => {
    const r = areaRef.current!.getBoundingClientRect();
    return { x: clamp(((e.clientX - r.left) / r.width) * 100, 0, 100), y: clamp(((e.clientY - r.top) / r.height) * 100, 0, 100) };
  };

  const start = (e: React.PointerEvent, place?: Place, resize = false) => {
    if (busy || drag.current || !e.isPrimary) return;
    e.stopPropagation();
    const at = locate(e);
    areaRef.current!.setPointerCapture(e.pointerId);
    if (place) {
      cancelAsking();
      setSelectedId(place.id);
      setName(place.name);
      const origin = surface === 'plan' ? place.planRect! : { x: place.mapX!, y: place.mapY! };
      drag.current = resize ? { kind: 'resize', id: place.id } : { kind: 'move', id: place.id, dx: at.x - origin.x, dy: at.y - origin.y, moved: false };
    } else {
      setSelectedId(null);
      cancelAsking();
      drag.current = { kind: 'draw', startX: at.x, startY: at.y };
    }
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const at = locate(e);
    if (d.kind === 'draw') {
      if (surface === 'image') return;
      const x1 = snap(Math.min(d.startX, at.x)), y1 = snap(Math.min(d.startY, at.y));
      setDraft({ x: x1, y: y1, w: snap(Math.max(d.startX, at.x)) - x1, h: snap(Math.max(d.startY, at.y)) - y1 });
      return;
    }
    const place = places.find((p) => p.id === d.id)!;
    if (surface === 'image') {
      if (d.kind === 'move') {
        const x = at.x - d.dx, y = at.y - d.dy;
        if (!d.moved && Math.hypot(x - place.mapX!, y - place.mapY!) < 1.5) return;
        d.moved = true;
        setLive({ id: d.id, position: { mapX: clamp(x, 0, 100), mapY: clamp(y, 0, 100) } });
      }
      return;
    }
    const r = place.planRect!;
    const next = d.kind === 'resize'
      ? { ...r, w: clamp(snap(at.x - r.x), MIN, 100 - r.x), h: clamp(snap(at.y - r.y), MIN, 100 - r.y) }
      : { ...r, x: clamp(snap(at.x - d.dx), 0, 100 - r.w), y: clamp(snap(at.y - d.dy), 0, 100 - r.h) };
    setLive({ id: d.id, position: { planRect: next } });
  };

  const end = async (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (e.type === 'pointercancel') { setDraft(null); setLive(null); return; }
    if (d.kind === 'draw') {
      setName('');
      if (surface === 'image') {
        const at = locate(e);
        setAsking({ mapX: at.x, mapY: at.y });
      } else if (draft && draft.w >= MIN - 0.01 && draft.h >= MIN - 0.01) setAsking({ planRect: draft });
      else setDraft(null);
      return;
    }
    if (live) {
      setBusy(true);
      await onUpdate(live.id, live.position);
      setBusy(false);
      setLive(null);
    }
  };

  const finish = async (action: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) cancelAsking();
  };

  const rename = async () => {
    const next = name.trim();
    if (selected && next && next !== selected.name) await onUpdate(selected.id, { name: next });
  };

  const chip = 'shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900 flex flex-col h-[100dvh] overflow-hidden">
      <div className="px-3 py-2 flex justify-between items-center gap-3 shrink-0">
        <h2 className="text-white font-bold truncate">{surface === 'plan' ? '✏️ Plan' : '📍 Karte'}: {title}</h2>
        <button type="button" onClick={onClose} className="bg-orange-600 hover:bg-orange-500 text-white px-4 py-2 rounded-lg text-sm font-bold shrink-0">Fertig</button>
      </div>

      <div className="bg-white shrink-0 p-3 min-h-[104px] max-h-[55%] overflow-y-auto">
        {asking ? (
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) finish(() => onCreate(name.trim(), asking)); }} className="space-y-2">
            <div className="flex gap-2">
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={surface === 'plan' ? 'z.B. Küche oder Regal links' : 'Was ist hier?'} autoFocus autoComplete="off" enterKeyHint="done" className="flex-1 min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-bold focus:border-orange-500" />
              <button type="submit" disabled={!name.trim() || busy} className="shrink-0 px-4 bg-slate-900 text-white font-bold rounded-xl disabled:opacity-40">Anlegen</button>
            </div>
            {unplaced.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto items-center">
                <span className="text-xs text-slate-500 shrink-0">Oder:</span>
                {unplaced.map((p) => (
                  <button key={p.id} type="button" disabled={busy} onClick={() => finish(() => onUpdate(p.id, asking))} className={chip}>{p.name}</button>
                ))}
              </div>
            )}
            <div className="flex gap-2 items-center">
              {movable.length > 0 && (
                <select aria-label="Bestehenden Ort hierher verschieben" value="" disabled={busy} onChange={(e) => { const id = e.target.value; if (id) finish(() => onAdopt(id, asking)); }} className="flex-1 min-w-0 p-2 border border-slate-300 rounded-lg bg-white text-slate-700 text-sm">
                  <option value="">Bestehenden Ort hierher verschieben…</option>
                  {movable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <button type="button" onClick={cancelAsking} className="shrink-0 text-sm text-slate-600 font-bold px-2 py-2 ml-auto">Abbrechen</button>
            </div>
          </form>
        ) : selected && isPlaced(selected, surface) ? (
          <div className="space-y-2">
            <input type="text" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="w-full min-w-0 p-2.5 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-bold focus:border-orange-500" />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500">{surface === 'plan' ? 'Ziehen verschiebt, die Ecke ändert die Grösse.' : 'Ziehen verschiebt.'}</p>
              <button type="button" disabled={busy} onClick={() => finish(async () => { const ok = await onUpdate(selected.id, surface === 'plan' ? { planRect: NOT_PLACED.planRect } : { mapX: null, mapY: null }); if (ok) setSelectedId(null); return ok; })} className="shrink-0 text-sm font-bold text-red-700 px-2 py-1">Von der Karte nehmen</button>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-sm font-bold text-slate-700">{surface === 'plan' ? 'Zieh ein Rechteck für einen Raum oder ein Regal.' : 'Tippe dorthin, wo ein Ort liegt.'}</p>
            <p className="text-xs text-slate-500 mt-1">{unplaced.length > 0 ? `Noch nicht eingezeichnet: ${unplaced.map((p) => p.name).join(', ')}` : 'Bestehendes antippen, um es zu ändern.'}</p>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 m-2 flex items-center justify-center overflow-hidden [container-type:size]">
        <div
          ref={areaRef}
          data-testid="map-area"
          onPointerDown={(e) => start(e)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className="relative touch-none select-none cursor-crosshair"
        >
          {surface === 'plan'
            ? <PlanBackground className="w-[min(100cqw,100cqh)] rounded" />
            : <img src={imageUrl} alt={title} draggable={false} className="block max-w-[100cqw] max-h-[100cqh] rounded pointer-events-none" />}

          {places.filter((p) => isPlaced(p, surface)).map((p) => {
            const active = p.id === selectedId;
            if (surface === 'image') {
              const at = pointOf(p);
              return (
                <div key={p.id} onPointerDown={(e) => start(e, p)} className={`absolute -translate-x-1/2 -translate-y-1/2 max-w-[45%] truncate text-white text-xs font-bold px-2.5 py-1.5 rounded-full border-2 border-white shadow-lg ${active ? 'bg-red-600' : 'bg-orange-600'}`} style={{ left: `${at.x}%`, top: `${at.y}%` }}>{p.name}</div>
              );
            }
            const r = rectOf(p);
            return (
              <div key={p.id} onPointerDown={(e) => start(e, p)} className={`absolute border-2 rounded-sm flex items-center justify-center text-center ${active ? 'bg-red-50 border-red-600 z-10' : 'bg-orange-50 border-orange-500'}`} style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }}>
                <span className="text-[11px] leading-tight font-bold text-slate-900 break-words max-w-full max-h-full overflow-hidden p-1">{p.name}</span>
                {active && (
                  <div data-testid="resize" onPointerDown={(e) => start(e, p, true)} className="absolute -right-4 -bottom-4 w-8 h-8 flex items-center justify-center">
                    <span className="w-4 h-4 bg-red-600 border-2 border-white rounded-full shadow" />
                  </div>
                )}
              </div>
            );
          })}
          {draft && <div className="absolute border-2 border-dashed border-red-600 bg-red-100/60 pointer-events-none" style={{ left: `${draft.x}%`, top: `${draft.y}%`, width: `${draft.w}%`, height: `${draft.h}%` }} />}
          {asking?.mapX != null && <div className="absolute w-5 h-5 bg-red-600 rounded-full border-2 border-white shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${asking.mapX}%`, top: `${asking.mapY}%` }} />}
        </div>
      </div>
    </div>
  );
}
