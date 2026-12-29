"use client";

import Link from 'next/link';
import { childrenOf, pathTo, type Place, type RootMap, type Surface } from '../lib/places';
import { PlacePreview } from './PlaceMap';

type Step = { place: Place; source: RootMap; href: string; surface: Surface; highlight: { x: number; y: number } | { id: string } };

// Der Weg zum Item in Bildern: Grundstück -> Haus -> Keller -> Regal
export default function LocationTrail({ places, rootMap, locationId }: { places: Place[]; rootMap: RootMap; locationId: string }) {
  const path = pathTo(places, locationId);
  const steps = path.flatMap((place, i): Step[] => {
    const parent = i === 0 ? null : path[i - 1];
    const source = parent || rootMap;
    const href = parent ? `/locations/${parent.id}` : '/locations';
    if (place.mapX != null && place.mapY != null && source.imageUrl) return [{ place, source, href, surface: 'image', highlight: { x: place.mapX, y: place.mapY } }];
    if (place.planRect && source.hasPlan) return [{ place, source, href, surface: 'plan', highlight: { id: place.id } }];
    return [];
  });
  return (
    <div>
      <p className="font-medium text-slate-800 mb-3">
        📍 {path.map((place, i) => (
          <span key={place.id}>
            {i > 0 && <span className="text-slate-400"> › </span>}
            <Link href={`/locations/${place.id}`} className="underline decoration-dotted underline-offset-4 hover:text-orange-700">{place.name}</Link>
          </span>
        ))}
      </p>
      {steps.length > 0 && (
        <ol className="flex gap-3 overflow-x-auto pb-3 items-start">
          {steps.map((s, i) => (
            <li key={s.place.id} className="shrink-0 w-32">
              <Link href={s.href}>
                <PlacePreview source={s.source} surface={s.surface} places={childrenOf(places, s.place.parentId || null)} highlight={s.highlight} className="rounded-lg border border-slate-200" />
                <span className="block text-xs font-bold text-slate-700 mt-1 break-words">{i + 1}. {s.place.name}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
