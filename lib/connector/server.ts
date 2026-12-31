// Werkzeuge, mit denen Claude im Gespräch das Inventar liest und ergänzt
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { CategoryConfig } from '../categories';
import { childrenOf, newLocationCode, pathTo, withDescendants, type Place } from '../places';
import { itemSearchText, matchesQuery, normalize } from '../search';
import { getStockLevel, getStockMode, isListedInInventory, isLowStock, STOCK_LEVELS, updateForLevel, updateForQuantity } from '../stock';
import type { Item, Store } from './store';

const INSTRUCTIONS = `ShedSync ist das Inventar einer privaten Werkstatt samt Haus: Lagerorte (verschachtelt, z.B. Keller › Regal links › Box) und die Items darin.

Typische Situation: Die Person läuft durch ihre Räume und erzählt, was wo liegt, oft im Sprachmodus und mit den Händen beschäftigt.

So gehst Du vor:
- Hole zu Beginn einmal den Überblick. Kläre, an welchem Lagerort die Person steht. Der gilt, bis sie einen anderen nennt. Fehlt er, lege ihn an.
- Lass sie erzählen. Speichere in Paketen, sobald ein Abschnitt fertig ist, und frage nicht nach jedem einzelnen Gegenstand.
- Was schon erfasst ist, ergänzt oder korrigierst Du, statt es doppelt anzulegen.
- Ungefähre Angaben wie "oben links" oder "zweites Fach" gehören ins Feld stelle.
- Kleinkram und gemischter Inhalt ("in der Kiste sind Pinsel, Rollen und Klebeband") wird EIN Item mit bestand "ohne" und dem Inhalt als Tags.
- Verbrauchsmaterial wie Schrauben oder Leim bekommt bestand "fuellstand". Gezählt wird nur, wenn sie eine Zahl nennt oder es ein einzelnes Gerät ist.
- Kategorien haben eigene Felder (im Überblick in Klammern, z.B. Länge und Durchmesser). Genannte Werte gehören in felder, die wichtigste Grösse zusätzlich in den Namen.
- Masse, Marken und Mengen nie erfinden. Bei Unklarheit, die später stört, stelle höchstens eine kurze Frage.
- Bestätige kurz, was Du gespeichert hast. Im Sprachmodus ein bis zwei Sätze, keine Listen und keine IDs vorlesen.`;

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
const problem = (value: string) => ({ ...text(value), isError: true });

const LEVEL = z.enum(['voll', 'ausreichend', 'knapp', 'leer']);
const LEVELS = { voll: 'full', ausreichend: 'ok', knapp: 'low', leer: 'empty' } as const;

const placePath = (places: Place[], id?: string) => pathTo(places, id).map((p) => p.name).join(' › ');

function describeStock(item: Item): string {
  const mode = getStockMode(item);
  if (mode === 'none') return 'ohne Bestand';
  return mode === 'level' ? STOCK_LEVELS[getStockLevel(item)].label : `${item.quantity ?? 0} Stück`;
}

function describeItem(item: Item, places: Place[], lent: Map<string, string>): string {
  return [
    `${item.name || 'Unbenannt'} [${item.id}]`,
    item.shoppingOnly ? 'nur Einkaufsnotiz' : placePath(places, item.locationId) || 'ohne Lagerort',
    item.spotNote ? `Stelle: ${item.spotNote}` : '',
    item.shoppingOnly ? '' : describeStock(item),
    item.category || (item.shoppingOnly ? '' : 'nicht einsortiert'),
    ...Object.entries(item.attributes || {}).filter(([, value]) => value).map(([field, value]) => `${field}: ${value}`),
    item.tags?.length ? `Tags: ${item.tags.join(', ')}` : '',
    item.onShoppingList ? 'auf der Einkaufsliste' : '',
    lent.has(item.id) ? `verliehen an ${lent.get(item.id)}` : '',
  ].filter(Boolean).join(' | ');
}

function findCategory(categories: CategoryConfig[], name?: string) {
  if (!name) return undefined;
  return categories.find((c) => normalize(c.name) === normalize(name));
}

const FIELDS = z.record(z.string().max(100), z.string().trim().max(120));

// "Länge", "laenge" und "Länge (mm)" meinen dasselbe Feld.
const fieldKey = (name: string) => normalize(name.replace(/\(.*?\)/g, '')).trim();

// Ordnet genannte Felder denen der Kategorie zu. Leerer Text entfernt den Wert.
function mergeFields(current: Record<string, string>, wanted: Record<string, string>, category?: CategoryConfig) {
  const attributes = { ...current };
  const unknown: string[] = [];
  const offered = [...new Set([...(category?.attributes || []), ...Object.keys(current)])];
  for (const [name, value] of Object.entries(wanted)) {
    const field = offered.find((f) => normalize(f) === normalize(name)) ?? offered.find((f) => fieldKey(f) === fieldKey(name));
    if (!field) unknown.push(name);
    else if (value) attributes[field] = value;
    else delete attributes[field];
  }
  return { attributes, unknown };
}

const fieldHint = (category?: CategoryConfig) => category
  ? `${category.name} hat ${category.attributes.length > 0 ? `die Felder: ${category.attributes.join(', ')}` : 'keine eigenen Felder'}.`
  : 'Felder gibt es nur mit Kategorie.';

export function buildServer(store: Store): McpServer {
  const server = new McpServer({ name: 'shedsync', title: 'ShedSync', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  server.registerTool('ueberblick', {
    title: 'Überblick',
    description: 'Alle Lagerorte als Baum mit IDs und Anzahl Items, dazu die Kategorien. Am Anfang eines Gesprächs einmal aufrufen.',
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => {
    const [places, items, categories] = await Promise.all([store.places(), store.items(), store.categories()]);
    const listed = items.filter(isListedInInventory);
    const lines: string[] = [];
    const walk = (parentId: string | null, depth: number) => childrenOf(places, parentId).forEach((p) => {
      const inside = new Set(withDescendants(places, p.id));
      lines.push(`${'  '.repeat(depth)}- ${p.name} [${p.id}]: ${listed.filter((i) => inside.has(i.locationId)).length} Items`);
      walk(p.id, depth + 1);
    });
    walk(null, 0);
    return text([
      `Lagerorte:\n${lines.join('\n') || '(noch keine)'}`,
      `Kategorien: ${categories.map((c) => c.name + (c.attributes.length > 0 ? ` (Felder: ${c.attributes.join(', ')})` : '')).join('; ')}`,
      `Insgesamt ${listed.length} Items, ${listed.filter(isLowStock).length} davon knapp, ${items.filter((i) => i.onShoppingList).length} Einträge auf der Einkaufsliste.`,
    ].join('\n\n'));
  });

  server.registerTool('items_suchen', {
    title: 'Items suchen',
    description: 'Findet Items nach Stichworten und/oder Lagerort (inklusive Unterorten). Für "wo ist…", "was liegt in…", "habe ich noch…" und vor dem Erfassen, um Doppeltes zu vermeiden.',
    inputSchema: z.object({
      suche: z.string().max(200).optional().describe('Stichworte, z.B. "torx schrauben"'),
      ort_id: z.string().max(100).optional(),
      nur: z.enum(['knapp', 'einkaufsliste', 'verliehen']).optional(),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ suche, ort_id, nur }) => {
    const [places, items, loans] = await Promise.all([store.places(), store.items(), store.loans()]);
    if (ort_id && !places.some((p) => p.id === ort_id)) return problem('Diesen Lagerort gibt es nicht.');
    const lent = new Map<string, string>(loans.map((l) => [l.itemId, l.borrowerName]));
    const inside = ort_id ? new Set(withDescendants(places, ort_id)) : null;
    const hits = items.filter((i) =>
      (!inside || inside.has(i.locationId))
      && (!suche || matchesQuery(itemSearchText(i, placePath(places, i.locationId)), suche))
      && (nur === 'einkaufsliste' ? i.onShoppingList : isListedInInventory(i))
      && (nur !== 'knapp' || isLowStock(i))
      && (nur !== 'verliehen' || lent.has(i.id)));
    if (hits.length === 0) return text('Nichts gefunden.');
    const shown = hits.slice(0, 80);
    return text(shown.map((i) => describeItem(i, places, lent)).join('\n') + (hits.length > shown.length ? `\n… und ${hits.length - shown.length} weitere. Suche genauer.` : ''));
  });

  server.registerTool('ort_anlegen', {
    title: 'Lagerort anlegen',
    description: 'Legt einen neuen Lagerort an, wahlweise innerhalb eines bestehenden. Gibt die ID zurück.',
    inputSchema: z.object({ name: z.string().trim().min(1).max(100), in_ort_id: z.string().max(100).optional().describe('ID des übergeordneten Orts') }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ name, in_ort_id }) => {
    const places = await store.places();
    if (in_ort_id && !places.some((p) => p.id === in_ort_id)) return problem('Den übergeordneten Lagerort gibt es nicht.');
    const existing = childrenOf(places, in_ort_id || null).find((p) => normalize(p.name) === normalize(name));
    if (existing) return text(`Gibt es dort schon: ${existing.name} [${existing.id}]`);
    const id = await store.createPlace({ name, parentId: in_ort_id || null, code: newLocationCode(), imageUrl: '', createdAt: new Date().toISOString() });
    return text(`Angelegt: ${name} [${id}]`);
  });

  server.registerTool('items_erfassen', {
    title: 'Items erfassen',
    description: 'Legt neue Items an, am besten mehrere auf einmal. Gleichnamiges am selben Ort wird übersprungen und mit ID gemeldet, dann bei Bedarf item_aendern benutzen.',
    inputSchema: z.object({
      items: z.array(z.object({
        name: z.string().trim().min(1).max(120).describe('kurz und so, wie man danach suchen würde'),
        ort_id: z.string().max(100).optional().describe('ohne Angabe: Lagerort unbekannt'),
        stelle: z.string().trim().max(120).optional().describe('ungefähre Stelle am Ort, z.B. "oben links"'),
        kategorie: z.string().max(100).optional().describe('exakt eine Kategorie aus dem Überblick, ohne die Felder in Klammern; weglassen, wenn unklar'),
        felder: FIELDS.optional().describe('Felder der Kategorie aus dem Überblick, z.B. {"Länge (mm)": "80", "Durchmesser": "5"}'),
        tags: z.array(z.string().trim().min(1).max(60)).max(60).optional(),
        bestand: z.enum(['menge', 'fuellstand', 'ohne']).describe('menge = gezählt, fuellstand = Verbrauchsmaterial, ohne = Kiste, deren Inhalt in den Tags steht'),
        menge: z.number().int().min(0).max(100000).optional(),
        fuellstand: LEVEL.optional(),
      })).min(1).max(60),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ items: wanted }) => {
    const [places, items, categories] = await Promise.all([store.places(), store.items(), store.categories()]);
    const unknown = wanted.find((w) => w.ort_id && !places.some((p) => p.id === w.ort_id));
    if (unknown) return problem(`Nichts gespeichert: Den Lagerort ${unknown.ort_id} gibt es nicht.`);

    const key = (name: string, place?: string) => `${place || ''}|${normalize(name)}`;
    const present = new Map(items.filter(isListedInInventory).map((i) => [key(i.name || '', i.locationId), i]));
    const skipped: string[] = [], notes: string[] = [], fresh: Record<string, unknown>[] = [];
    const createdAt = new Date().toISOString();
    for (const w of wanted) {
      const k = key(w.name, w.ort_id);
      const same = present.get(k);
      if (same) { skipped.push(`${same.name} [${same.id}]`); continue; }
      const category = findCategory(categories, w.kategorie);
      if (w.kategorie && !category) notes.push(`Kategorie „${w.kategorie}“ gibt es nicht, ${w.name} bleibt in der Inbox.`);
      const { attributes, unknown: unknownFields } = mergeFields({}, w.felder || {}, category);
      if (unknownFields.length > 0) notes.push(`${w.name}: Nicht gespeichert: ${unknownFields.join(', ')}. ${fieldHint(category)}`);
      const mode = { menge: 'count', fuellstand: 'level', ohne: 'none' }[w.bestand];
      const base = { onShoppingList: false, quantity: w.menge ?? 1, minQuantity: null, stockMode: mode };
      const data = {
        name: w.name, ean: '', productUrl: '', imageUrl: '', attributes, tagX: null, tagY: null,
        locationId: w.ort_id || '', spotNote: w.stelle || '', category: category?.name || '', tags: [...new Set(w.tags || [])],
        ...base, ...updateForLevel(base, mode === 'level' ? LEVELS[w.fuellstand || 'ausreichend'] : 'ok'),
        via: 'claude', createdAt,
      };
      fresh.push(data);
      present.set(k, { id: 'soeben erfasst', ...data });
    }
    const ids = fresh.length > 0 ? await store.createItems(fresh) : [];
    return text([
      ids.length > 0 ? `Gespeichert (${ids.length}): ${ids.map((id, i) => `${fresh[i].name} [${id}]`).join(', ')}` : 'Nichts Neues gespeichert.',
      skipped.length > 0 ? `Schon vorhanden: ${skipped.join(', ')}` : '',
      ...notes,
    ].filter(Boolean).join('\n'));
  });

  server.registerTool('item_aendern', {
    title: 'Item ändern',
    description: 'Ergänzt oder korrigiert ein bestehendes Item: umbenennen, verschieben, Stelle, Felder wie Länge und Durchmesser, Tags, Bestand, Einkaufsliste. Nur angegebene Felder ändern sich.',
    inputSchema: z.object({
      id: z.string().min(1).max(100),
      name: z.string().trim().min(1).max(120).optional(),
      ort_id: z.string().max(100).optional(),
      stelle: z.string().trim().max(120).optional().describe('leerer Text entfernt die Angabe'),
      kategorie: z.string().max(100).optional(),
      felder: FIELDS.optional().describe('Felder der Kategorie aus dem Überblick, z.B. {"Länge (mm)": "80"}; leerer Text entfernt den Wert, nicht genannte bleiben'),
      tags_dazu: z.array(z.string().trim().min(1).max(60)).max(60).optional(),
      tags_weg: z.array(z.string().max(60)).max(60).optional(),
      menge: z.number().int().min(0).max(100000).optional().describe('neue Gesamtmenge'),
      menge_veraendern: z.number().int().min(-100000).max(100000).optional().describe('z.B. -3 für drei verbraucht, 5 für fünf gekauft'),
      fuellstand: LEVEL.optional(),
      einkaufsliste: z.boolean().optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async (a) => {
    const [places, items, categories] = await Promise.all([store.places(), store.items(), store.categories()]);
    const item = items.find((i) => i.id === a.id);
    if (!item) return problem('Dieses Item gibt es nicht.');
    if (a.ort_id && !places.some((p) => p.id === a.ort_id)) return problem('Diesen Lagerort gibt es nicht.');
    const category = findCategory(categories, a.kategorie);
    if (a.kategorie && !category) return problem(`Diese Kategorie gibt es nicht. Möglich sind: ${categories.map((c) => c.name).join(', ')}`);

    const fieldCategory = category || findCategory(categories, item.category);
    const fields = a.felder && mergeFields(item.attributes || {}, a.felder, fieldCategory);
    if (fields && fields.unknown.length > 0) return problem(`Nichts geändert, unbekannte Felder: ${fields.unknown.join(', ')}. ${fieldHint(fieldCategory)}`);

    const change: Record<string, unknown> = {};
    let delta = 0;
    if (a.name) change.name = a.name;
    if (a.ort_id && a.ort_id !== item.locationId) Object.assign(change, { locationId: a.ort_id, tagX: null, tagY: null, spotNote: '' });
    if (a.stelle !== undefined) change.spotNote = a.stelle;
    if (category) change.category = category.name;
    if (fields && Object.keys(a.felder || {}).length > 0) change.attributes = fields.attributes;
    if (a.tags_dazu || a.tags_weg) {
      const away = new Set((a.tags_weg || []).map(normalize));
      change.tags = [...new Set([...(item.tags || []), ...(a.tags_dazu || [])])].filter((t) => !away.has(normalize(t)));
    }
    if (a.menge !== undefined || a.menge_veraendern !== undefined) {
      const before = Number(item.quantity) || 0;
      const quantity = Math.max(0, (a.menge ?? before) + (a.menge_veraendern ?? 0));
      Object.assign(change, updateForQuantity(item, quantity), { stockMode: 'count' });
      // Nur echtes Verbrauchen und Nachkaufen zählt für den Verbrauch, nicht eine Korrektur.
      if (a.menge === undefined) delta = quantity - before;
    } else if (a.fuellstand) Object.assign(change, updateForLevel(item, LEVELS[a.fuellstand]), { stockMode: 'level' });
    if (a.einkaufsliste !== undefined) change.onShoppingList = a.einkaufsliste;
    if (Object.keys(change).length === 0) return problem('Keine Änderung angegeben.');
    await store.updateItem(item.id, change, delta);
    return text(`Geändert: ${describeItem({ ...item, ...change }, places, new Map())}`);
  });

  server.registerTool('einkauf_notieren', {
    title: 'Einkauf notieren',
    description: 'Schreibt Dinge auf die Einkaufsliste, die nicht im Inventar sind. Für bestehende Items item_aendern mit einkaufsliste benutzen.',
    inputSchema: z.object({ eintraege: z.array(z.string().trim().min(1).max(120)).min(1).max(40) }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ eintraege }) => {
    const open = new Set((await store.items()).filter((i) => i.onShoppingList).map((i) => normalize(i.name || '')));
    const fresh = [...new Set(eintraege)].filter((e) => !open.has(normalize(e)));
    if (fresh.length === 0) return text('Steht alles schon auf der Einkaufsliste.');
    const createdAt = new Date().toISOString();
    await store.createItems(fresh.map((name) => ({ name, shoppingOnly: true, onShoppingList: true, category: '', tags: [], quantity: 1, locationId: '', via: 'claude', createdAt })));
    return text(`Notiert: ${fresh.join(', ')}`);
  });

  server.registerTool('erfassung_zuruecknehmen', {
    title: 'Erfassung zurücknehmen',
    description: 'Löscht Items wieder, die Du in den letzten 24 Stunden selbst erfasst hast, z.B. nach einem Hörfehler. Andere Items lassen sich hiermit nicht löschen.',
    inputSchema: z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(60) }),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, async ({ ids }) => {
    const [items, loans] = await Promise.all([store.items(), store.loans()]);
    const since = Date.now() - 86_400_000;
    const lent = new Set(loans.map((l) => l.itemId));
    const allowed = items.filter((i) => ids.includes(i.id) && i.via === 'claude' && new Date(i.createdAt).getTime() > since && !lent.has(i.id));
    if (allowed.length > 0) await store.deleteItems(allowed.map((i) => i.id));
    const refused = new Set(ids).size - allowed.length;
    return text(`${allowed.length} zurückgenommen${allowed.length ? `: ${allowed.map((i) => i.name).join(', ')}` : ''}.${refused > 0 ? ` ${refused} nicht: unbekannt, älter oder nicht hier erfasst. Das geht nur in der App.` : ''}`);
  });

  return server;
}
