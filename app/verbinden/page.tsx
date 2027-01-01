import { headers } from 'next/headers';
import ApproveConnection from '../../components/ApproveConnection';
import { findClient, oauthEnabled, originOf, redirectWith, validChallenge } from '../../lib/connector/oauth';

// Hierher schickt ein KI-Programm die Person, damit sie dem Zugriff zustimmt
export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const get = (name: string) => (typeof query[name] === 'string' ? (query[name] as string) : '');
  const client = oauthEnabled() ? findClient(get('client_id'), get('redirect_uri')) : null;

  if (!client || get('response_type') !== 'code' || get('code_challenge_method') !== 'S256' || !validChallenge(get('code_challenge'))) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="max-w-md text-slate-700">{oauthEnabled() ? 'Diese Anfrage ist ungültig. Starte die Verbindung in Deiner KI neu.' : 'Dafür muss die Anmeldung für ShedSync eingeschaltet sein.'}</p>
      </main>
    );
  }
  const redirect = get('redirect_uri');
  return (
    <ApproveConnection
      name={client.name}
      host={new URL(redirect).host}
      request={{ client: get('client_id'), redirect, challenge: get('code_challenge'), state: get('state') }}
      denyUrl={redirectWith(redirect, { error: 'access_denied', state: get('state'), iss: originOf(await headers()) })}
    />
  );
}
