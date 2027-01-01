import { mailForToken, serverConfigured } from '../../../lib/connector/access';
import { foundWorkspace } from '../../../lib/connector/store';

// Gründet eine Werkstatt, oder übernimmt eine von vor der Anmeldung für ihren festgelegten Besitzer.
export async function POST(request: Request): Promise<Response> {
  const fail = (error: string, status: number) => Response.json({ error }, { status });
  if (!serverConfigured()) return fail('Auf dem Server fehlt noch FIREBASE_SERVICE_ACCOUNT.', 503);

  const mail = await mailForToken((request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!mail) return fail('Melde Dich nochmals an.', 401);
  const id = (await request.json().catch(() => null))?.id;
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,60}$/.test(id)) return fail('Der Name darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten.', 400);

  try {
    const result = await foundWorkspace(id, mail);
    if (result === 'taken') return fail('Diesen Namen gibt es schon. Lass Dich einladen oder nimm einen anderen.', 409);
    if (result === 'unclaimed') return fail('Diese Werkstatt gibt es schon, aber sie hat noch keinen Besitzer. Er muss zuerst auf dem Server eingetragen werden.', 403);
    return Response.json({ id });
  } catch (e) {
    console.error('Werkstatt gründen:', e);
    return fail('Datenbank nicht erreichbar.', 503);
  }
}
