// Was auf ein Item-Etikett gehört. Schrauben, Dübel, Kabel usw. sucht man nach
// der Grösse, sie steht darum gross und allein. Werkzeug zeigt Name und Tags.
import { normalize } from './search';

export type LabelItem = {
  id: string;
  name?: string;
  tags?: string[];
  category?: string;
  attributes?: Record<string, string>;
};

export type LabelText = { size: string; name: string; tags: string[] };

const TOOLS = /werkzeug|maschine|saege|garten/;
const NUM = '\\d+(?:[.,]\\d+)?';
// Von genau nach allgemein: M16x1,5 / M20, 5x80 / 3x1,5 mm², 7-11 mm / 12 mm
const SIZES = [
  new RegExp(`(?<![\\p{L}\\d])M\\d+(?:\\s*[x×]\\s*${NUM})?(?![\\p{L}\\d])`, 'u'),
  new RegExp(`(?<![\\p{L}\\d.,])${NUM}(?:\\s*[x×]\\s*${NUM})+(?:\\s*(?:mm²|mm|cm)(?!\\p{L}))?(?![\\p{L}\\d])`, 'u'),
  new RegExp(`(?<![\\p{L}\\d.,])(?:${NUM}\\s*[-–]\\s*)?${NUM}\\s*(?:mm²|mm|cm)(?!\\p{L})`, 'u'),
];

function fieldValue(item: LabelItem, field: string): string {
  const entry = Object.entries(item.attributes || {}).find(([key, value]) => value && normalize(key).startsWith(field));
  return entry ? entry[1].trim().replace(/\s*mm$/i, '') : '';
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
