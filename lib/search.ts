// Suche, die mit deutscher Alltagssprache klarkommt: mehrere Wörter in beliebiger
// Reihenfolge, Umlaute (duebel = Dübel), einfache Mehrzahl (Schrauben -> Holzschraube).
export function normalize(text: string): string {
  return text.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/×/g, 'x');
}

// Grundformen einer möglichen Mehrzahl. Sie müssen am Wortende stehen, sonst
// fände "Schrauben" auch jeden "Akkuschrauber".
function singulars(word: string): string[] {
  if (word.length < 5 || /\d/.test(word)) return [];
  return ['ern', 'en', 'er', 'n', 'e', 's'].filter((end) => word.endsWith(end)).map((end) => word.slice(0, -end.length));
}

const endsWord = (text: string, form: string) => new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])').test(text);

export function tokenize(query: string): string[] {
  return normalize(query).split(/[\s,;]+/).filter(Boolean);
}

export function matchesQuery(haystack: string, query: string): boolean {
  const text = normalize(haystack);
  return tokenize(query).every((word) => text.includes(word) || singulars(word).some((form) => endsWord(text, form)));
}

type Searchable = { name?: string; ean?: string; category?: string; tags?: string[]; spotNote?: string; attributes?: Record<string, string> };

export function itemSearchText(item: Searchable, locationPath = ''): string {
  return [item.name, item.ean, item.category, item.spotNote, ...(item.tags || []), ...Object.values(item.attributes || {}), locationPath]
    .filter(Boolean).join(' ');
}
