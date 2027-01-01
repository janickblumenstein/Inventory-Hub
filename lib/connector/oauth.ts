// Anmeldung für KI-Programme, die keinen Schlüssel annehmen, z.B. ChatGPT (OAuth 2.1 mit PKCE).
// Programme und Codes stehen signiert in ihren eigenen Kennungen, gespeichert wird nur der
// fertige Schlüssel. Er liegt bei den übrigen KI-Schlüsseln und lässt sich dort löschen.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { LOGIN_REQUIRED } from '../login';
import { serverConfigured } from './access';

const CODE_SECONDS = 120;

export type OAuthClient = { name: string; redirects: string[] };
type Grant = { workspaceId: string; person: string; client: string; redirect: string; challenge: string; id: string; until: number };

// Ohne Google-Anmeldung wüsste der Server nicht, wer da zustimmt.
export const oauthEnabled = () => LOGIN_REQUIRED && serverConfigured();

const mac = (purpose: string, value: string) =>
  createHmac('sha256', process.env.FIREBASE_SERVICE_ACCOUNT || 'emulator').update(`shedsync-${purpose}:${value}`).digest();

function same(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

function seal(purpose: string, data: unknown): string {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${body}.${mac(purpose, body).toString('base64url')}`;
}

function unseal<T>(purpose: string, sealed: string): T | null {
  const [body, signature, rest] = sealed.split('.');
  if (!body || !signature || rest !== undefined || !same(Buffer.from(signature, 'base64url'), mac(purpose, body))) return null;
  return JSON.parse(Buffer.from(body, 'base64url').toString()) as T;
}

// Adresse, unter der die Anfrage hereinkam (hinter Vercel steht sie in den x-forwarded-Feldern)
export function originOf(headers: Headers): string {
  const host = headers.get('x-forwarded-host') || headers.get('host') || '';
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  return `${headers.get('x-forwarded-proto')?.split(',')[0] || (local ? 'http' : 'https')}://${host}`;
}

export function validRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 500 || !URL.canParse(uri)) return false;
  const { protocol, hostname, hash, username } = new URL(uri);
  if (hash || username) return false;
  return protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));
}

export const registerClient = (client: OAuthClient) => seal('client', client);

export function findClient(clientId: unknown, redirect: unknown): OAuthClient | null {
  if (typeof clientId !== 'string' || typeof redirect !== 'string') return null;
  const client = unseal<OAuthClient>('client', clientId);
  return client?.redirects.includes(redirect) ? client : null;
}

export const validChallenge = (challenge: unknown): challenge is string => typeof challenge === 'string' && /^[\w-]{43}$/.test(challenge);

export const createCode = (grant: Omit<Grant, 'id' | 'until'>) =>
  seal('code', { ...grant, id: randomBytes(24).toString('hex'), until: Date.now() + CODE_SECONDS * 1000 });

// Prüft den Code und liefert den Schlüssel dazu. Derselbe Code ergibt immer denselben
// Schlüssel, darum fällt beim Speichern auf, wenn er ein zweites Mal eingelöst wird.
export function openCode(code: string, clientId: string, redirect: string, verifier: string) {
  const grant = unseal<Grant>('code', code);
  if (!grant || grant.until < Date.now() || grant.client !== clientId || grant.redirect !== redirect) return null;
  if (createHash('sha256').update(verifier).digest('base64url') !== grant.challenge) return null;
  const key = `${grant.workspaceId}.${mac('key', grant.id).toString('hex').slice(0, 48)}`;
  return { key, workspaceId: grant.workspaceId, person: grant.person, app: findClient(clientId, redirect)?.name || '' };
}

export function redirectWith(redirect: string, values: Record<string, string | undefined>): string {
  const url = new URL(redirect);
  for (const [name, value] of Object.entries(values)) if (value) url.searchParams.set(name, value);
  return url.toString();
}
