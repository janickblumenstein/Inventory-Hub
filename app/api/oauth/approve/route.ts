import { mailForToken } from '../../../../lib/connector/access';
import { createCode, findClient, oauthEnabled, originOf, redirectWith, validChallenge } from '../../../../lib/connector/oauth';
import { isMember } from '../../../../lib/connector/store';

// Ein angemeldetes Mitglied hat auf /verbinden zugestimmt
export async function POST(request: Request): Promise<Response> {
  const fail = (error: string, status: number) => Response.json({ error }, { status });
  if (!oauthEnabled()) return fail('Dafür muss die Anmeldung eingeschaltet sein.', 404);
  const mail = await mailForToken((request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!mail) return fail('Melde Dich nochmals an.', 401);

  const { workspaceId, client, redirect, challenge, state } = (await request.json().catch(() => null)) || {};
  if (!findClient(client, redirect) || !validChallenge(challenge)) return fail('Diese Anfrage ist ungültig. Starte die Verbindung in Deiner KI neu.', 400);
  if (typeof workspaceId !== 'string' || !/^[a-z0-9-]{1,100}$/.test(workspaceId)) return fail('Diese Werkstatt gibt es nicht.', 400);
  try {
    if (!(await isMember(workspaceId, mail))) return fail('Du bist nicht Mitglied dieser Werkstatt.', 403);
  } catch (e) {
    console.error('KI verbinden:', e);
    return fail('Datenbank nicht erreichbar.', 503);
  }
  const code = createCode({ workspaceId, person: mail, client, redirect, challenge });
  return Response.json({ redirect: redirectWith(redirect, { code, state: typeof state === 'string' ? state : undefined, iss: originOf(request.headers) }) });
}
