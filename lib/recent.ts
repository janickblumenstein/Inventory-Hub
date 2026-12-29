// Zuletzt geöffnete Items, nur auf diesem Gerät
const KEY = 'shedsync_recent';

export function recentItems(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}

export function rememberItem(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify([id, ...recentItems().filter((i) => i !== id)].slice(0, 20))); } catch { /* egal */ }
}
