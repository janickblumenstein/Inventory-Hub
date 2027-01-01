import { oauthEnabled, registerClient, validRedirect } from '../../../../lib/connector/oauth';

// Ein KI-Programm stellt sich vor. Zugriff gibt das noch keinen, den erteilt erst ein Mitglied.
export async function POST(request: Request): Promise<Response> {
  if (!oauthEnabled()) return new Response(null, { status: 404 });
  const body = await request.json().catch(() => null);
  const redirects = body?.redirect_uris;
  if (!Array.isArray(redirects) || redirects.length < 1 || redirects.length > 5 || !redirects.every(validRedirect)) {
    return Response.json({ error: 'invalid_redirect_uri' }, { status: 400 });
  }
  const name = (typeof body.client_name === 'string' ? body.client_name.replace(/[^\p{L}\p{N} .,()_-]/gu, '').trim().slice(0, 60) : '') || 'KI-Programm';
  return Response.json({
    client_id: registerClient({ name, redirects }),
    client_name: name,
    redirect_uris: redirects,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
