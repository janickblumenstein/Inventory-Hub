// Symbole für Etiketten: einmal automatisch suchen, dann am Item gespeichert.
import { doc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { getAiCode } from './ai';
import { labelDiameter, type LabelIcon, type LabelItem } from './labelText';

const MAX_PER_REQUEST = 20;

export const iconUrl = (icon: string) => `https://api.iconify.design/${icon.replace(':', '/')}.svg`;

export async function loadIcon(icon: string, name: string, auto: boolean): Promise<LabelIcon> {
  const res = await fetch(iconUrl(icon), { signal: AbortSignal.timeout(8_000) });
  const svg = await res.text();
  if (!res.ok || !svg.startsWith('<svg')) throw new Error('Das Symbol konnte nicht geladen werden.');
  return { icon, svg, name, auto };
}

export async function findIcons(items: Pick<LabelItem, 'name' | 'tags' | 'category'>[]): Promise<{ icon: string; candidates: string[] }[]> {
  const res = await fetch('/api/label-icons', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-ai-code': encodeURIComponent(getAiCode()) },
    body: JSON.stringify({ items: items.map(({ name, tags, category }) => ({ name, tags, category })) }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Die Symbolsuche hat nicht geantwortet.');
  return data.results;
}

// Automatisch gewählte Symbole werden nach einer Umbenennung neu gesucht
function needsIcon(item: LabelItem): boolean {
  if (labelDiameter(item)) return false; // zeigt schon den Punkt in Originalgrösse
  return !item.labelIcon || (item.labelIcon.auto && item.labelIcon.name !== (item.name || ''));
}

// Ergänzt fehlende Symbole vor dem Druck. Klappt es nicht, wird ohne gedruckt.
export async function withLabelIcons<T extends LabelItem>(workspaceId: string, items: T[]): Promise<T[]> {
  const missing = getAiCode() ? items.filter(needsIcon) : [];
  const icons = new Map<string, LabelIcon>();
  try {
    for (let i = 0; i < missing.length; i += MAX_PER_REQUEST) {
      const part = missing.slice(i, i + MAX_PER_REQUEST);
      const found = await findIcons(part);
      await Promise.all(part.map(async (item, k) => {
        const name = item.name || '';
        const labelIcon = found[k]?.icon ? await loadIcon(found[k].icon, name, true) : { icon: '', svg: '', name, auto: true };
        icons.set(item.id, labelIcon);
        updateDoc(doc(db, 'workspaces', workspaceId, 'items', item.id), { labelIcon }).catch(() => {});
      }));
    }
  } catch (e) {
    console.error('Etikett-Symbole:', e);
  }
  return items.map((item) => {
    const labelIcon = icons.get(item.id) ?? (needsIcon(item) ? undefined : item.labelIcon);
    return { ...item, labelIcon };
  });
}
