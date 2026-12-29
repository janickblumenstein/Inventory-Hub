"use client";

import { useState } from 'react';
import { childrenOf, NOT_PLACED, pathTo, type Place, type RootMap, type Surface } from '../lib/places';
import { createPlace, updatePlace } from '../lib/placeStore';
import PlaceMap from './PlaceMap';
import PlaceMapEditor from './PlaceMapEditor';

type Props = {
  workspaceId: string;
  parentId: string | null;
  title: string;
  source: RootMap;
  places: Place[];
  counts: Record<string, number>;
  items?: any[];
  onPlaces: (update: (prev: Place[]) => Place[]) => void;
  onSource: (change: Partial<RootMap>) => Promise<boolean>;
  onEdited?: () => void;
  // weitere Knöpfe der jeweiligen Seite (Foto, Luftbild, Foto-Tagging …)
  children?: React.ReactNode;
};

export const MAP_BUTTON = 'min-w-0 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-2 rounded-xl hover:bg-slate-50 transition text-center cursor-pointer';

export default function PlaceMapSection({ workspaceId, parentId, title, source, places, counts, items, onPlaces, onSource, onEdited, children }: Props) {
  const [editing, setEditing] = useState<Surface | null>(null);
  const here = childrenOf(places, parentId);
  const blocked = new Set([...here.map((p) => p.id), ...pathTo(places, parentId).map((p) => p.id)]);

  const update = async (id: string, change: Partial<Place>) => {
    const before = places.find((p) => p.id === id)!;
    onPlaces((prev) => prev.map((p) => (p.id === id ? { ...p, ...change } : p)));
    try {
      await updatePlace(workspaceId, id, change);
      return true;
    } catch {
      onPlaces((prev) => prev.map((p) => (p.id === id ? before : p)));
      alert('Speichern hat nicht geklappt.');
      return false;
    }
  };

  const openPlan = async () => {
    if (source.hasPlan || await onSource({ hasPlan: true })) setEditing('plan');
  };

  return (
    <div>
      <PlaceMap source={source} places={here} counts={counts} items={items} />
      <div className="grid grid-cols-2 gap-2 mt-3">
        {source.imageUrl && <button type="button" onClick={() => setEditing('image')} className={MAP_BUTTON}>📍 Orte einzeichnen</button>}
        <button type="button" onClick={openPlan} className={MAP_BUTTON}>✏️ {source.hasPlan ? 'Plan ändern' : 'Plan zeichnen'}</button>
        {children}
      </div>
      {editing && (
        <PlaceMapEditor
          title={title}
          imageUrl={source.imageUrl}
          surface={editing}
          places={here}
          movable={places.filter((p) => !blocked.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'))}
          onUpdate={update}
          onAdopt={(id, position) => update(id, { ...NOT_PLACED, ...position, parentId })}
          onCreate={async (name, position) => {
            try {
              const created = await createPlace(workspaceId, { name, parentId, ...position });
              onPlaces((prev) => [...prev, created]);
              return true;
            } catch {
              alert('Speichern hat nicht geklappt.');
              return false;
            }
          }}
          onClose={() => { setEditing(null); onEdited?.(); }}
        />
      )}
    </div>
  );
}
