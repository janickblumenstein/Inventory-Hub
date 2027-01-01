import { oauthEnabled, originOf } from '../../../../lib/connector/oauth';

// Sagt KI-Programmen, wo sie sich für /api/claude anmelden
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const path = ((await params).path || []).join('/');
  if (!oauthEnabled() || !['', 'api/claude'].includes(path)) return new Response(null, { status: 404 });
  const origin = originOf(request.headers);
  return Response.json({
    resource: `${origin}/api/claude`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['inventar'],
    resource_name: 'ShedSync',
  });
}
