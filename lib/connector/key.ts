// Schlüssel für die Claude-Verbindung: "<workspace>.<geheimnis>". In der Datenbank
// liegt nur der Hash, der Schlüssel selbst wird ein einziges Mal angezeigt.
export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createKey(workspaceId: string): string {
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${workspaceId}.${secret}`;
}
