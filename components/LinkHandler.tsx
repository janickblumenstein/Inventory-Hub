"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

type Handle = { remove?: () => void };
type AppPlugin = { addListener?: (event: string, run: (data: { url?: string }) => void) => Handle | Promise<Handle> };

// Android-App: Ein gescanntes Etikett kommt als Link herein. Capacitor hält ihn
// zurück, bis hier jemand zuhört, das klappt also auch, wenn die App erst startet.
export default function LinkHandler() {
  const router = useRouter();

  useEffect(() => {
    const app = (window as { Capacitor?: { Plugins?: { App?: AppPlugin } } }).Capacitor?.Plugins?.App;
    if (!app?.addListener) return;

    let stopped = false;
    let handle: Handle | undefined;
    Promise.resolve(app.addListener('appUrlOpen', ({ url }) => {
      if (!url || !URL.canParse(url)) return;
      const { pathname } = new URL(url);
      if (/^\/(?:item|locations)\/[\w-]+\/?$/.test(pathname)) router.push(pathname);
    })).then((h) => { if (stopped) h?.remove?.(); else handle = h; });
    return () => { stopped = true; handle?.remove?.(); };
  }, [router]);

  return null;
}
