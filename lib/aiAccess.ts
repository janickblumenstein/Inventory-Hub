// Zugang zur Gemini-API, nur auf dem Server verwenden.
import { timingSafeEqual } from 'node:crypto';

export type Access = 'ready' | 'wrong-code' | 'not-configured';

export const DEFAULT_MODEL = 'gemini-3.8-flash';

export function checkAccess(request: Request): Access {
  const expected = process.env.AI_ACCESS_CODE;
  if (!process.env.GEMINI_API_KEY || !expected) return 'not-configured';
  let given = '';
  try { given = decodeURIComponent(request.headers.get('x-ai-code') || ''); } catch { /* ungültig kodiert */ }
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? 'ready' : 'wrong-code';
}

// Textanfrage mit fester Antwortform
export async function askGemini(prompt: string, schema: object): Promise<unknown> {
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const base = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com';
  const res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, thinkingConfig: { thinkingLevel: 'LOW' } },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  return JSON.parse((data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join(''));
}
