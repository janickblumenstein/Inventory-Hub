import { compressImage, fileToBase64 } from './image';

export type AiObject = {
  name: string;
  category: string;
  tags: string[];
  count: number;
  countable: boolean;
  x: number;
  y: number;
};

const CODE_KEY = 'shedsync_ai_code';
export const getAiCode = () => { try { return localStorage.getItem(CODE_KEY) || ''; } catch { return ''; } };
export const setAiCode = (code: string) => { try { localStorage.setItem(CODE_KEY, code.trim()); } catch { /* egal */ } };

async function call(body: Record<string, unknown>): Promise<AiObject[]> {
  let res: Response;
  try {
    res = await fetch('/api/recognize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ai-code': encodeURIComponent(getAiCode()) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Keine Verbindung.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Die Bilderkennung hat nicht geantwortet.');
  return data.objects;
}

type Vocabulary = { categories: string[]; tags: string[] };

export async function recognizeItem(file: File, vocab: Vocabulary): Promise<AiObject | null> {
  const image = await fileToBase64(await compressImage(file, 1280, 0.8));
  return (await call({ mode: 'item', image, ...vocab }))[0] ?? null;
}

export const recognizeScene = (imageUrl: string, vocab: Vocabulary) => call({ mode: 'scene', imageUrl, ...vocab });

export async function checkAi(): Promise<'ready' | 'wrong-code' | 'not-configured' | 'offline'> {
  try {
    const res = await fetch('/api/recognize', { headers: { 'x-ai-code': encodeURIComponent(getAiCode()) }, cache: 'no-store' });
    return (await res.json()).status;
  } catch {
    return 'offline';
  }
}
