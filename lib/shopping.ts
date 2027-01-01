// Kaufverlauf und Einkaufsrhythmus. Liegt als ein Dokument unter settings/shopping,
// nach Namen geordnet, damit auch notierte Dinge ohne Inventar-Item ihren Verlauf behalten.
import { normalize } from './search';

export type ShoppingEntry = {
  name: string;
  dates?: string[];           // Kauftage als JJJJ-MM-TT
  rhythm?: number;            // Tage zwischen zwei Käufen, 0 = nie vorschlagen
  rhythmBy?: 'ki' | 'hand';   // von Hand gesetzt hat Vorrang vor der KI
};
export type ShoppingLog = Record<string, ShoppingEntry>;

const DAY = 86_400_000;
export const MAX_RHYTHM = 730;

export const shoppingKey = (name: string) => normalize(name).replace(/\s+/g, ' ').trim();

// Kalendertag in der Schweiz, auch wenn der Server in einer anderen Zeitzone läuft
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date());
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

const sortedDates = (entry: ShoppingEntry) => [...new Set(entry.dates || [])].sort();
export const lastBought = (entry: ShoppingEntry): string | undefined => sortedDates(entry).at(-1);

// Üblicher Abstand aus dem Verlauf: der mittlere der letzten Abstände, damit ein Ausreisser nichts verzieht.
export function measuredRhythm(entry: ShoppingEntry): number | null {
  const dates = sortedDates(entry).slice(-7);
  if (dates.length < 3) return null;
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d)).sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  return Math.round(gaps.length % 2 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2);
}

export const rhythmOf = (entry: ShoppingEntry): number | null => entry.rhythm ?? measuredRhythm(entry);

export type Suggestion = { key: string; name: string; last: string; rhythm: number; since: number };

// Was nach seinem Rhythmus wieder fällig ist. Lange nicht mehr Gekauftes wird wohl nicht mehr gebraucht.
export function dueEntries(log: ShoppingLog, onList: Set<string>, day = today()): Suggestion[] {
  return Object.entries(log).flatMap(([key, entry]) => {
    const rhythm = rhythmOf(entry);
    const last = lastBought(entry);
    if (!rhythm || !last || onList.has(key)) return [];
    const since = daysBetween(last, day);
    const early = Math.min(3, Math.floor(rhythm / 5));
    if (since < rhythm - early || since > rhythm * 3 + 30) return [];
    return [{ key, name: entry.name, last, rhythm, since }];
  }).sort((a, b) => b.since / b.rhythm - a.since / a.rhythm);
}

export function rhythmText(days: number): string {
  if (days === 1) return 'jeden Tag';
  if (days === 7) return 'jede Woche';
  return days % 7 === 0 && days <= 70 ? `alle ${days / 7} Wochen` : `alle ${days} Tage`;
}
export const sinceText = (days: number) => (days <= 0 ? 'heute' : days === 1 ? 'gestern' : `vor ${days} Tagen`);
