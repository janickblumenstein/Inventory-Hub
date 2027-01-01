import { createMcpHandler } from '@modelcontextprotocol/server';
import { buildServer } from '../../../lib/connector/server';
import { oauthEnabled, originOf } from '../../../lib/connector/oauth';
import { accessForKey, Store, type Access } from '../../../lib/connector/store';

// Anschluss für Claude, ChatGPT und andere KI (Model Context Protocol). Der Schlüssel
// aus den App-Einstellungen oder der Anmeldung bestimmt, welche Werkstatt gemeint ist.
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  const key = (request.headers.get('x-api-key') || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '').trim();
  let access: Access | null;
  try {
    access = await accessForKey(key);
  } catch (e) {
    console.error('Claude-Verbindung:', e);
    return Response.json({ error: 'Datenbank nicht erreichbar' }, { status: 503 });
  }
  if (!access) {
    // Der Hinweis führt KI-Programme ohne Schlüssel zur Anmeldung.
    const headers: Record<string, string> = oauthEnabled() ? { 'WWW-Authenticate': `Bearer resource_metadata="${originOf(request.headers)}/.well-known/oauth-protected-resource/api/claude"` } : {};
    return Response.json({ error: 'Schlüssel fehlt oder ist ungültig' }, { status: 401, headers });
  }

  const store = new Store(access.workspaceId, access.person);
  return createMcpHandler(() => buildServer(store), { onerror: (e) => console.error('Claude-Verbindung:', e) }).fetch(request);
}

export { handle as GET, handle as POST, handle as DELETE };
