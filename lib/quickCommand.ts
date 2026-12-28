// Versteht kurze deutsche Zurufe, getippt oder über das Mikrofon der Tastatur.
import { normalize } from './search';

export type QuickAction =
  | { type: 'list'; subject: string }
  | { type: 'bought'; subject: string; amount?: number }
  | { type: 'used'; subject: string; amount: number }
  | { type: 'level'; subject: string; level: 'full' | 'low' | 'empty' }
  | { type: 'find'; subject: string };

const NUMBERS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6,
  sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwoelf: 12, zwanzig: 20, hundert: 100,
};

export function takeAmount(text: string): { amount?: number; rest: string } {
  const m = text.match(/^(\S+)\s+(.+)$/);
  if (!m) return { rest: text };
  // "4x40 Schrauben" ist eine Grösse, keine Menge
  const digits = m[1].match(/^(\d{1,4})x?$/i);
  const amount = digits ? Number(digits[1]) : NUMBERS[normalize(m[1])];
  return amount ? { amount, rest: m[2] } : { rest: text };
}

const cleanSubject = (s: string) => s
  .replace(/^(?:bitte|mal|noch|wieder|neue[nrs]?|die|der|das|den|dem|etwas|ein paar)\s+/gi, '')
  .replace(/\s+(?:bitte|noch|mal)$/gi, '')
  .replace(/[.!?]+$/, '').trim();

const splitList = (s: string) => s.split(/\s*[,;\n]\s*|(?<!-)\s+und\s+/i).map(cleanSubject).filter(Boolean);

export function parseCommand(input: string): QuickAction[] {
  const text = input
    .replace(/^\s*(?:(?:ok(?:ay)?|hey)[,\s]+)?(?:google|gemini|shedsync)\b[,\s]*/i, '')
    .replace(/[.!?]+\s*$/, '').replace(/^\s*bitte\s+/i, '').trim();
  if (!text) return [];
  let m: RegExpMatchArray | null;

  if ((m = text.match(/^(?:wo\s+(?:ist|sind|liegt|liegen|habe?\s+ich)|such(?:e|st du)?|find(?:e)?|zeig(?:e)?(?:\s+mir)?|wie\s*viele?)\s+(.+?)(?:\s+(?:hab(?:e)?\s+ich|haben\s+wir|sind|ist|gibt\s+es)\b.*)?$/i))
    || (m = text.match(/^hab(?:e|en)?\s+(?:ich|wir)\s+(?:noch\s+)?(.+)$/i))) {
    return [{ type: 'find', subject: cleanSubject(m[1]) }];
  }

  const level = (s: string): 'full' | 'low' | 'empty' =>
    /voll|aufgefuellt|nachgefuellt/.test(normalize(s)) ? 'full' : /knapp|fast|wenig|bald/.test(normalize(s)) ? 'low' : 'empty';
  if ((m = text.match(/^(.+?)\s+(?:ist|sind|wird|werden|geht|gehen)\s+((?:wieder\s+|fast\s+|bald\s+|jetzt\s+)*(?:leer|alle|aus|knapp|wenig|voll|aufgef(?:ü|ue)llt|nachgef(?:ü|ue)llt|ausgegangen|aufgebraucht|zu\s*ende))$/i))) {
    const lv = /\bgeh(?:t|en)\s+aus$/i.test(text) ? 'low' : level(m[2]);
    return splitList(m[1]).map((subject) => ({ type: 'level', subject, level: lv }));
  }

  if ((m = text.match(/^(?:ich\s+habe?\s+|wir\s+haben\s+)?(.+?)\s+(verbraucht|gebraucht|entnommen|rausgenommen|genommen|gekauft|nachgekauft|besorgt)$/i))) {
    const bought = /gekauft|besorgt/i.test(m[2]);
    return splitList(m[1]).map((part) => {
      const { amount, rest } = takeAmount(part);
      return bought
        ? { type: 'bought', subject: cleanSubject(rest), amount }
        : { type: 'used', subject: cleanSubject(rest), amount: amount ?? 1 };
    });
  }

  const subject = text
    .replace(/^(?:erg(?:ä|ae)nze?n?|f(?:ü|ue)ge?n?|setze?n?|schreibe?n?|packe?n?|nimm|notiere?n?|(?:ich|wir)\s+brauchen?|(?:ich|wir)\s+m(?:ü|ue)ssen?|kaufen?)\s+/i, '')
    .replace(/\s*\b(?:auf|zur|zu|fuer|für|in|an|der)\s+(?:die\s+|der\s+|den\s+|meine[rn]?\s+)*(?:einkaufs?liste|einkaufszettel|liste)\b.*$/i, '')
    .replace(/\s+(?:hinzu(?:f(?:ü|ue)gen)?|kaufen|einkaufen|nachkaufen|bestellen|besorgen)$/i, '');
  return splitList(subject).map((s) => ({ type: 'list', subject: s }));
}
