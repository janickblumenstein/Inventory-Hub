import { oauthEnabled, originOf } from '../../../lib/connector/oauth';

export async function GET(request: Request): Promise<Response> {
  if (!oauthEnabled()) return new Response(null, { status: 404 });
  const origin = originOf(request.headers);
  return Response.json({
    issuer: origin,
    authorization_endpoint: `${origin}/verbinden`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['inventar'],
    authorization_response_iss_parameter_supported: true,
  });
}
