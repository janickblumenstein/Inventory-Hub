// Was auf ein Item-Etikett gehört. Schrauben, Dübel, Kabel usw. sucht man nach
// der Grösse, sie steht darum gross und allein. Werkzeug zeigt Name und Tags.
import { normalize } from './search';

// icon leer = bewusst ohne. auto = von der App gewählt, für den Namen in name.
export type LabelIcon = { icon: string; svg: string; name: string; auto: boolean };

export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export type LabelItem = {
  id: string;
  name?: string;
  tags?: string[];
  category?: string;
  attributes?: Record<string, string>;
  labelIcon?: LabelIcon;
};

export type LabelText = { size: string; name: string; tags: string[] };

const TOOLS = /werkzeug|maschine|saege|garten/;
const NUM = '\\d+(?:[.,]\\d+)?';
// Von genau nach allgemein: M16x1,5 / M20, 5x80 / 3x1,5 mm², 7-11 mm / 12 mm
const SIZES = [
  new RegExp(`(?<![\\p{L}\\d])M\\d+(?:\\s*[x×]\\s*${NUM})?(?![\\p{L}\\d])`, 'u'),
  new RegExp(`(?<![\\p{L}\\d.,])(?:${NUM}\\s*[-–]\\s*)?${NUM}(?:\\s*[x×]\\s*${NUM})+(?:\\s*(?:mm²|mm|cm)(?!\\p{L}))?(?![\\p{L}\\d])`, 'u'),
  new RegExp(`(?<![\\p{L}\\d.,])(?:${NUM}\\s*[-–]\\s*)?${NUM}\\s*(?:mm²|mm|cm)(?!\\p{L})`, 'u'),
];

function fieldValue(item: LabelItem, field: string): string {
  const entry = Object.entries(item.attributes || {}).find(([key, value]) => value && normalize(key).startsWith(field));
  return entry ? entry[1].trim().replace(/\s*mm$/i, '') : '';
}

const ROUND = /schraube|duebel|nagel|naegel|stift|bolzen|gewinde|mutter/;

// Durchmesser in mm für den massstabsgetreuen Punkt auf dem Etikett, sonst null.
// Bei einem Bereich (4–5) zählt der grössere Wert.
export function labelDiameter(item: LabelItem): number | null {
  if (TOOLS.test(normalize(item.category || ''))) return null;
  const toMm = (value: string) => Number(value.replace(',', '.')) || null;

  const field = fieldValue(item, 'durchmesser');
  if (field) {
    const match = field.match(new RegExp(`^(?:[MØ]\\s*)?(?:${NUM}\\s*[-–]\\s*)?(${NUM})$`, 'i'));
    return match ? toMm(match[1]) : null;
  }

  // Ohne Feld nur aus dem Namen lesen, wenn es sicher etwas Rundes ist
  const name = item.name || '';
  if (!ROUND.test(normalize([name, ...(item.tags || [])].join(' ')))) return null;
  const metric = name.match(SIZES[0])?.[0].match(/\d+/);
  if (metric) return toMm(metric[0]);
  const size = name.match(SIZES[1])?.[0] || '';
  const sides = size.match(new RegExp(NUM, 'g')) || [];
  if (sides.length !== 2 || /mm²|cm/.test(size)) return null;
  const [diameter, length] = sides.map(toMm);
  return diameter && length && diameter < length ? diameter : null;
}

const withUnit = (value: string) => (/^[\d.,]+$/.test(value) ? `${value} mm` : value);

export function labelText(item: LabelItem): LabelText {
  const full = (item.name || 'Item').trim();
  const words = normalize(full);
  const tags = (item.tags || []).filter((tag) => !words.includes(normalize(tag)));
  if (TOOLS.test(normalize(item.category || ''))) return { size: '', name: full, tags };

  const found = SIZES.map((pattern) => full.match(pattern)?.[0]).find(Boolean) || '';
  const diameter = fieldValue(item, 'durchmesser');
  const length = fieldValue(item, 'laenge');
  const size = diameter && length
    ? `${diameter}x${length}`
    : (found.replace(/\s*[x×]\s*/g, 'x').replace(/(x[\d.,]+)\s*mm$/, '$1') || withUnit(diameter || length));
  if (!size) return { size: '', name: full, tags };

  // Rest des Namens ohne die Grösse und ohne übrig gebliebene Satzzeichen
  const name = found
    ? full.replace(found, ' ').replace(/\(\s*(?:ca\.)?\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/ ([,;)])/g, '$1').replace(/, (?=\()/g, ' ').replace(/\( /g, '(').replace(/^[\s,;–-]+|[\s,;–-]+$/g, '')
    : full;
  return { size, name, tags: name ? [] : tags };
}
