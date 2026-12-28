// Teilen-Menü öffnen. Die Android-WebView kennt navigator.share nicht, darum in
// der App das Capacitor-Plugin; als letzter Ausweg die Zwischenablage.
export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

const isCancel = (e: unknown) => /abort|cancel/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);

export async function shareText(title: string, text: string): Promise<ShareResult> {
  const cap = (window as any).Capacitor;
  try {
    if (cap?.isNativePlatform?.() && cap.isPluginAvailable?.('Share')) {
      await cap.Plugins.Share.share({ title, text });
      return 'shared';
    }
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text });
      return 'shared';
    }
  } catch (e) {
    if (isCancel(e)) return 'cancelled';
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
