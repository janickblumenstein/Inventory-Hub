import { oauthEnabled, openCode } from '../../../../lib/connector/oauth';
import { saveAppKey } from '../../../../lib/connector/store';

// Tauscht den einmaligen Code gegen den Schlüssel
export async function POST(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });
  if (!oauthEnabled()) return new Response(null, { status: 404 });
  const form = new URLSearchParams(await request.text());
  const get = (name: string) => form.get(name) || '';
  if (get('grant_type') !== 'authorization_code') return fail('unsupported_grant_type');
  const grant = openCode(get('code'), get('client_id'), get('redirect_uri'), get('code_verifier'));
  if (!grant) return fail('invalid_grant');
  try {
    if (!(await saveAppKey(grant))) return fail('invalid_grant');
  } catch (e) {
    console.error('KI verbinden:', e);
    return fail('temporarily_unavailable', 503);
  }
  return Response.json({ access_token: grant.key, token_type: 'Bearer', scope: 'inventar' }, { headers });
}
