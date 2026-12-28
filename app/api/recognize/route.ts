import { timingSafeEqual } from 'node:crypto';

// Bilderkennung über die Gemini-API. Benötigt auf dem Server:
//   GEMINI_API_KEY  Schlüssel aus Google AI Studio
//   AI_ACCESS_CODE  frei gewählter Code, den man in den App-Einstellungen einträgt.
//                   Ohne ihn könnte jeder, der die Adresse kennt, auf Deine Kosten abfragen.
// Optional: GEMINI_MODEL
export const maxDuration = 60;

const DEFAULT_MODEL = 'gemini-3.8-flash';
const BUCKET_PATH = '/v0/b/werkstatt-hub.firebasestorage.app/o/';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

type Access = 'ready' | 'wrong-code' | 'not-configured';

function checkAccess(request: Request): Access {
  const expected = process.env.AI_ACCESS_CODE;
  if (!process.env.GEMINI_API_KEY || !expected) return 'not-configured';
  let given = '';
  try { given = decodeURIComponent(request.headers.get('x-ai-code') || ''); } catch { /* ungültig kodiert */ }
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? 'ready' : 'wrong-code';
}

export async function GET(request: Request) {
  return Response.json({ status: checkAccess(request) });
}

const fail = (error: string, status: number) => Response.json({ error }, { status });

// Am Inhalt statt am Content-Type erkennen: der ist bei Uploads nicht verlässlich.
function imageType(buf: Buffer): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (/^ftyp(heic|heix|mif1)/.test(buf.toString('latin1', 4, 12))) return 'image/heic';
  return null;
}

async function loadImage(body: any): Promise<{ data: string; mimeType: string } | null> {
  if (typeof body.image === 'string') return toInlineData(Buffer.from(body.image, 'base64'));
  if (typeof body.imageUrl !== 'string') return null;
  const url = new URL(body.imageUrl);
  // Nur Bilder aus dem eigenen Speicher abrufen, sonst wäre das ein offener Proxy.
  const allowed = url.origin === 'https://firebasestorage.googleapis.com'
    || (process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === '1' && url.origin === 'http://127.0.0.1:9199');
  if (!allowed || !url.pathname.startsWith(BUCKET_PATH)) return null;
  const res = await fetch(url, { redirect: 'error' });
  return res.ok ? toInlineData(Buffer.from(await res.arrayBuffer())) : null;
}

function toInlineData(buf: Buffer) {
  const mimeType = imageType(buf);
  return mimeType && buf.length <= MAX_IMAGE_BYTES ? { data: buf.toString('base64'), mimeType } : null;
}

const strings = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max).map((s) => s.slice(0, 60)) : [];

function buildPrompt(mode: 'item' | 'scene', categories: string[], tags: string[]) {
  const task = mode === 'item'
    ? 'Das Foto zeigt EINEN Gegenstand, der inventarisiert werden soll. Gib genau einen Eintrag zurück: den Gegenstand im Vordergrund.'
    : 'Das Foto zeigt einen Lagerort (Regal, Schublade, Kiste). Liste die einzeln erkennbaren Gegenstände auf, höchstens 25. Gleiche Gegenstände, die beieinander liegen, sind EIN Eintrag mit Anzahl.';
  return `Du hilfst bei der Inventur einer privaten Werkstatt in der Schweiz. ${task}
Regeln:
- name: kurze deutsche Bezeichnung, wie man sie beim Suchen eintippen würde. Lies Beschriftungen, Marken, Modellnummern und Grössenangaben auf Verpackungen ab und nimm sie in den Namen auf.
- Masse (z.B. 4x40) und Modellnummern nur nennen, wenn sie lesbar sind. Nie schätzen.
- Bei Schrauben und Kleinteilen die Art angeben, soweit sichtbar (Holzschraube, Maschinenschraube, Dübel, Mutter; Kopfform und Antrieb als Tags).
- category: genau eine aus dieser Liste, oder leer, wenn keine passt: ${JSON.stringify(categories)}
- tags: 1 bis 4 Stichworte. Wenn passend, exakt aus dieser Liste: ${JSON.stringify(tags)}
- count: sichtbare Anzahl. countable: false bei losen Kleinteilen, Schüttgut, Flüssigkeiten und Verbrauchsmaterial.
- box_2d: Umriss als [ymin, xmin, ymax, xmax], normiert auf 0 bis 1000.
- Lass weg, was Du nicht sicher erkennst.`;
}

const SCHEMA = {
  type: 'object',
  properties: {
    objects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          category: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          count: { type: 'integer' },
          countable: { type: 'boolean' },
          box_2d: { type: 'array', items: { type: 'integer' } },
        },
        required: ['name', 'category', 'tags', 'count', 'countable', 'box_2d'],
      },
    },
  },
  required: ['objects'],
};

function clean(raw: any, categories: string[]) {
  const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  const box = Array.isArray(raw.box_2d) && raw.box_2d.length === 4 && raw.box_2d.every((n: unknown) => Number.isFinite(n))
    ? raw.box_2d.map((n: number) => Math.min(1000, Math.max(0, n))) : [500, 500, 500, 500];
  return {
    name,
    category: categories.includes(raw.category) ? raw.category : '',
    tags: [...new Set(strings(raw.tags, 4).map((t) => t.trim()).filter(Boolean))],
    count: Number.isInteger(raw.count) && raw.count > 0 ? Math.min(raw.count, 999) : 1,
    countable: raw.countable !== false,
    x: (box[1] + box[3]) / 20,
    y: (box[0] + box[2]) / 20,
  };
}

export async function POST(request: Request) {
  const access = checkAccess(request);
  if (access === 'not-configured') return fail('Die Bilderkennung ist noch nicht eingerichtet (siehe Einstellungen).', 503);
  if (access === 'wrong-code') return fail('Der Zugangscode für die Bilderkennung fehlt oder stimmt nicht (siehe Einstellungen).', 401);

  let body: any, image;
  try {
    body = await request.json();
    image = await loadImage(body);
  } catch {
    return fail('Das Bild konnte nicht gelesen werden.', 400);
  }
  if (!image) return fail('Das Bild konnte nicht gelesen werden.', 400);

  const mode = body.mode === 'scene' ? 'scene' : 'item';
  const categories = strings(body.categories, 40);
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const base = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com';
  try {
    const res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ inlineData: image }, { text: buildPrompt(mode, categories, strings(body.tags, 300)) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: SCHEMA,
          thinkingConfig: { thinkingLevel: 'LOW' },
        },
      }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!res.ok) {
      console.error('Gemini', res.status, (await res.text()).slice(0, 500));
      if (res.status === 429) return fail('Das Kontingent der Bilderkennung ist gerade erschöpft. Versuch es später nochmals.', 429);
      return fail(`Google hat die Anfrage abgelehnt (Fehler ${res.status}).`, 502);
    }
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
    const objects = (JSON.parse(text).objects || []).map((o: unknown) => clean(o, categories)).filter(Boolean).slice(0, mode === 'item' ? 1 : 25);
    return Response.json({ objects });
  } catch (e) {
    console.error('Bilderkennung:', e);
    return fail((e as Error).name === 'TimeoutError' ? 'Die Bilderkennung hat zu lange gebraucht.' : 'Die Antwort der Bilderkennung war unbrauchbar.', 502);
  }
}
