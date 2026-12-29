"use client";

import Link from 'next/link';
import { useState } from 'react';
import { AERIAL_CREDIT, isPlaced, type Place, type Surface } from '../lib/places';

type ItemDot = { id: string; name?: string; tagX?: number | null; tagY?: number | null };
type MapSource = { imageUrl?: string; hasPlan?: boolean; aerial?: unknown };

const PLAN_GRID = {
  backgroundImage: 'linear-gradient(#e2e8f0 1px, transparent 1px), linear-gradient(90deg, #e2e8f0 1px, transparent 1px)',
  backgroundSize: '8.3333% 8.3333%',
};

export function PlanBackground({ className = '', ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`aspect-square bg-white ${className}`} style={PLAN_GRID} {...props} />;
}

// Kleine Karte mit genau einer hervorgehobenen Stelle
export function PlacePreview({ source, surface, places, highlight, byHeight = false, className = '' }: {
  source: MapSource;
  surface: Surface;
  places?: Place[];
  highlight: { x: number; y: number } | { id: string };
  // Höhe gibt der Rahmen vor statt der Breite
  byHeight?: boolean;
  className?: string;
}) {
  if (surface === 'plan') {
    return (
      <div className={`relative overflow-hidden ${className}`}>
        <PlanBackground className={byHeight ? 'h-full' : 'w-full'} />
        {(places || []).filter((p) => p.planRect).map((p) => {
          const active = 'id' in highlight && p.id === highlight.id;
          return (
            <div key={p.id} className={`absolute border ${active ? 'bg-red-600 border-red-700' : 'bg-slate-200 border-slate-400'}`} style={{ left: `${p.planRect!.x}%`, top: `${p.planRect!.y}%`, width: `${p.planRect!.w}%`, height: `${p.planRect!.h}%` }} />
          );
        })}
      </div>
    );
  }
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <img src={source.imageUrl} alt="" loading="lazy" className={`block ${byHeight ? 'h-full w-auto' : 'w-full h-auto'}`} />
      {'x' in highlight && (
        <div className="absolute w-4 h-4 bg-red-600 border-2 border-white rounded-full shadow -translate-x-1/2 -translate-y-1/2" style={{ left: `${highlight.x}%`, top: `${highlight.y}%` }} />
      )}
    </div>
  );
}

// Karte zum Durchtippen: Unterorte führen eine Ebene tiefer, Item-Punkte zum Item.
export default function PlaceMap({ source, places, counts, items = [] }: {
  source: MapSource;
  places: Place[];
  counts: Record<string, number>;
  items?: ItemDot[];
}) {
  const [wanted, setWanted] = useState<Surface>('image');
  const surface: Surface = wanted === 'image' && source.imageUrl ? 'image' : source.hasPlan ? 'plan' : 'image';
  if (!source.imageUrl && !source.hasPlan) return null;
  const missing = places.filter((p) => !isPlaced(p, surface));

  return (
    <div>
      {source.imageUrl && source.hasPlan && (
        <div className="flex bg-slate-100 p-1 rounded-lg mb-2">
          {(['image', 'plan'] as Surface[]).map((s) => (
            <button key={s} type="button" aria-pressed={surface === s} onClick={() => setWanted(s)} className={`flex-1 py-1.5 text-xs font-bold rounded-md ${surface === s ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
              {s === 'image' ? (source.aerial ? 'Luftbild' : 'Foto') : 'Plan'}
            </button>
          ))}
        </div>
      )}
      <div className="relative rounded-xl overflow-hidden border-2 border-slate-200">
        {surface === 'image'
          ? <img src={source.imageUrl} alt="Karte dieses Orts" className="block w-full h-auto" />
          : <PlanBackground className="w-full" />}

        {surface === 'image' && items.filter((i) => i.tagX != null).map((i) => (
          <Link key={i.id} href={`/item/${i.id}`} aria-label={i.name || 'Item'} className="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={{ left: `${i.tagX}%`, top: `${i.tagY}%` }}>
            <span className="w-3 h-3 bg-green-500 rounded-full border-2 border-white shadow" />
          </Link>
        ))}

        {places.filter((p) => isPlaced(p, surface)).map((p) => (surface === 'image' ? (
          <Link key={p.id} href={`/locations/${p.id}`} className="absolute -translate-x-1/2 -translate-y-1/2 max-w-[45%] bg-orange-600 text-white text-xs font-bold px-2.5 py-1.5 rounded-full border-2 border-white shadow-lg truncate" style={{ left: `${p.mapX}%`, top: `${p.mapY}%` }}>
            {p.name}{counts[p.id] ? ` · ${counts[p.id]}` : ''}
          </Link>
        ) : (
          <Link key={p.id} href={`/locations/${p.id}`} className="absolute bg-orange-50 border-2 border-orange-500 rounded-sm p-1 flex flex-col items-center justify-center text-center overflow-hidden active:bg-orange-100" style={{ left: `${p.planRect!.x}%`, top: `${p.planRect!.y}%`, width: `${p.planRect!.w}%`, height: `${p.planRect!.h}%` }}>
            <span className="text-[11px] leading-tight font-bold text-orange-950 break-words max-w-full">{p.name}</span>
            {counts[p.id] > 0 && <span className="text-[10px] text-orange-900">{counts[p.id]}</span>}
          </Link>
        )))}
        {surface === 'image' && !!source.aerial && <span className="absolute bottom-0 right-0 bg-white/80 text-slate-700 text-[10px] px-1.5">{AERIAL_CREDIT}</span>}
      </div>
      {missing.length > 0 && <p className="text-xs text-slate-500 mt-1.5">Noch nicht eingezeichnet: {missing.map((p) => p.name).join(', ')}</p>}
    </div>
  );
}
