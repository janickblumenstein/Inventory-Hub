// Karte der Lagerorte. Jeder Ort kann ein Bild und einen gezeichneten Plan haben;
// seine Unterorte liegen darauf als Punkt (Bild) bzw. Rechteck (Plan). Alle Masse
// sind Prozent. Die oberste Ebene (Grundstück) steckt in settings/map.
export type Rect = { x: number; y: number; w: number; h: number };
export type Aerial = { e: number; n: number; width: number };
export type Place = {
  id: string;
  name: string;
  parentId?: string | null;
  code?: string;
  imageUrl?: string;
  hasPlan?: boolean;
  mapX?: number | null;
  mapY?: number | null;
  planRect?: Rect | null;
};
export type RootMap = { imageUrl?: string; hasPlan?: boolean; aerial?: Aerial | null };
export type Surface = 'image' | 'plan';

export const NOT_PLACED = { mapX: null, mapY: null, planRect: null };

export const isPlaced = (p: Place, surface: Surface) => (surface === 'image' ? p.mapX != null && p.mapY != null : !!p.planRect);

export const childrenOf = (places: Place[], parentId: string | null) =>
  places.filter((p) => (p.parentId || null) === parentId).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));

// Vom obersten Ort bis zum gesuchten. Bricht bei fehlerhaften Kreisverweisen ab.
export function pathTo(places: Place[], id: string | null | undefined): Place[] {
  const path: Place[] = [];
  let current = places.find((p) => p.id === id);
  while (current && !path.includes(current)) {
    path.unshift(current);
    current = places.find((p) => p.id === current!.parentId);
  }
  return path;
}

export function withDescendants(places: Place[], id: string): string[] {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    places.forEach((p) => { if (p.parentId === ids[i] && !ids.includes(p.id)) ids.push(p.id); });
  }
  return ids;
}

export const newLocationCode = () => 'LOC-' + Math.random().toString(36).substring(2, 6).toUpperCase();

// Luftbild von swisstopo, Koordinaten in LV95 (Meter)
export const AERIAL_RATIO = 4 / 3;
export const AERIAL_CREDIT = '© swisstopo';

export function aerialUrl({ e, n, width }: Aerial, pixels = 1200): string {
  const height = width / AERIAL_RATIO;
  const bbox = [e - width / 2, n - height / 2, e + width / 2, n + height / 2].map((v) => v.toFixed(1)).join(',');
  const params = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: 'ch.swisstopo.swissimage', STYLES: '',
    CRS: 'EPSG:2056', BBOX: bbox, WIDTH: String(pixels), HEIGHT: String(Math.round(pixels / AERIAL_RATIO)), FORMAT: 'image/jpeg',
  });
  return `https://wms.geo.admin.ch/?${params}`;
}

// Wird der Ausschnitt geändert, sollen gesetzte Punkte am selben Fleck der Erde bleiben.
export function moveToAerial(point: { mapX: number; mapY: number }, from: Aerial, to: Aerial) {
  const e = from.e + (point.mapX / 100 - 0.5) * from.width;
  const n = from.n - (point.mapY / 100 - 0.5) * (from.width / AERIAL_RATIO);
  const mapX = ((e - to.e) / to.width + 0.5) * 100;
  const mapY = ((to.n - n) / (to.width / AERIAL_RATIO) + 0.5) * 100;
  return mapX < 0 || mapX > 100 || mapY < 0 || mapY > 100 ? { mapX: null, mapY: null } : { mapX, mapY };
}
