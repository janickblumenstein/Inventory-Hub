import { createMcpHandler } from '@modelcontextprotocol/server';
import { buildServer } from '../../../lib/connector/server';
import { accessForKey, Store, type Access } from '../../../lib/connector/store';

// Anschluss für Claude (Model Context Protocol). Der Schlüssel aus den
// App-Einstellungen bestimmt, welche Werkstatt gemeint ist.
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
  if (!access) return Response.json({ error: 'Schlüssel fehlt oder ist ungültig' }, { status: 401 });

  const store = new Store(access.workspaceId, access.person);
  return createMcpHandler(() => buildServer(store), { onerror: (e) => console.error('Claude-Verbindung:', e) }).fetch(request);
}

export { handle as GET, handle as POST, handle as DELETE };
