// Werkzeuge, mit denen Claude im Gespräch das Inventar liest und ergänzt
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { CategoryConfig } from '../categories';
import { childrenOf, newLocationCode, pathTo, withDescendants, type Place } from '../places';
import { itemSearchText, matchesQuery, normalize } from '../search';
import { getStockLevel, getStockMode, isListedInInventory, isLowStock, STOCK_LEVELS, updateForLevel, updateForQuantity } from '../stock';
import { daysBetween, dueEntries, lastBought, MAX_RHYTHM, measuredRhythm, rhythmOf, rhythmText, shoppingKey, sinceText, today } from '../shopping';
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
- Einkaufen: Will die Person einkaufen gehen oder die Liste machen, rufe zuerst einkauf_vorbereiten auf. Nenne, was draufsteht, und frage kurz nach dem, was wohl fehlt. Auf die Liste kommt es erst nach ihrem Ja.
- Hat sie eingekauft ("alles ausser Milch"), benutze einkauf_erledigen. Nur so entsteht der Verlauf.
- Den Einkaufsrhythmus bestimmst Du, nicht die Person. Setze ihn mit einkauf_rhythmus ohne Rückfrage, sobald etwas regelmässig Gekauftes noch keinen hat, und passe ihn an, wenn der Verlauf deutlich abweicht. Von Hand gesetzte änderst Du nur, wenn sie es ausdrücklich sagt.
- Benutze für dasselbe Produkt immer den Namen aus Liste oder Verlauf, sonst zerfällt der Verlauf.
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
    description: 'Schreibt Dinge auf die Einkaufsliste, z.B. Lebensmittel. Gleichnamige Items aus dem Inventar werden erkannt.',
    inputSchema: z.object({ eintraege: z.array(z.string().trim().min(1).max(120)).min(1).max(40) }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ eintraege }) => {
    const items = await store.items();
    const open = new Set(items.filter((i) => i.onShoppingList).map((i) => shoppingKey(i.name || '')));
    const fresh = [...new Map(eintraege.map((e) => [shoppingKey(e), e])).entries()].filter(([key]) => !open.has(key)).map(([, e]) => e);
    if (fresh.length === 0) return text('Steht alles schon auf der Einkaufsliste.');
    const createdAt = new Date().toISOString();
    // Was es im Inventar gibt, kommt als dieses Item auf die Liste, nicht als doppelte Notiz.
    const known = new Map(items.filter(isListedInInventory).map((i) => [shoppingKey(i.name || ''), i]));
    for (const e of fresh) { const item = known.get(shoppingKey(e)); if (item) await store.updateItem(item.id, { onShoppingList: true }); }
    const notes = fresh.filter((e) => !known.has(shoppingKey(e)));
    if (notes.length > 0) await store.createItems(notes.map((name) => ({ name, shoppingOnly: true, onShoppingList: true, category: '', tags: [], quantity: 1, locationId: '', via: 'claude', createdAt })));
    return text(`Notiert: ${fresh.join(', ')}`);
  });

  server.registerTool('einkauf_vorbereiten', {
    title: 'Einkauf vorbereiten',
    description: 'Zeigt die Einkaufsliste, was nach dem üblichen Rhythmus wieder fällig ist, was im Inventar knapp ist und was zuletzt gekauft wurde. Für "was brauchen wir", "haben wir etwas vergessen", "was haben wir letzte Woche gekauft".',
    inputSchema: z.object({ verlauf_tage: z.number().int().min(1).max(365).optional().describe('wie weit zurück der Verlauf reicht, Standard 28') }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ verlauf_tage = 28 }) => {
    const [items, log] = await Promise.all([store.items(), store.shoppingLog()]);
    const day = today();
    const listed = items.filter((i) => i.onShoppingList);
    const due = dueEntries(log, new Set(listed.map((i) => shoppingKey(i.name || ''))), day);
    const low = items.filter((i) => isListedInInventory(i) && isLowStock(i) && !i.onShoppingList);
    const recent = new Map<string, string[]>();
    Object.values(log).forEach((e) => new Set(e.dates || []).forEach((d) => {
      if (daysBetween(d, day) <= verlauf_tage) recent.set(d, [...(recent.get(d) || []), e.name]);
    }));
    const rhythms = Object.values(log).map((e) => {
      const count = new Set(e.dates || []).size, last = lastBought(e), rhythm = rhythmOf(e), measured = measuredRhythm(e);
      const by = e.rhythm === undefined ? 'gemessen' : e.rhythmBy === 'hand' ? 'von Hand' : 'von der KI';
      return `${e.name}: ${rhythm === null ? 'noch kein Rhythmus' : rhythm === 0 ? 'nie vorschlagen' : rhythmText(rhythm)}${rhythm === null ? '' : ` (${by})`}${measured !== null && e.rhythm !== undefined ? `, gemessen ${measured} Tage` : ''}, ${count}-mal gekauft${last ? `, zuletzt ${last}` : ''}`;
    });
    return text([
      `Heute ist ${day}.`,
      `Auf der Liste: ${listed.map((i) => `${i.name} [${i.id}]`).join(', ') || '(leer)'}`,
      `Nach Rhythmus wieder fällig: ${due.map((d) => `${d.name} (zuletzt ${sinceText(d.since)}, ${rhythmText(d.rhythm)})`).join(', ') || '(nichts)'}`,
      `Im Inventar knapp, nicht auf der Liste: ${low.map((i) => i.name).join(', ') || '(nichts)'}`,
      `Gekauft in den letzten ${verlauf_tage} Tagen:\n${[...recent].sort(([a], [b]) => b.localeCompare(a)).map(([d, names]) => `${d}: ${names.join(', ')}`).join('\n') || '(nichts festgehalten)'}`,
      `Rhythmen:\n${rhythms.slice(0, 200).join('\n') || '(noch keine)'}`,
    ].join('\n\n'));
  });

  server.registerTool('einkauf_erledigen', {
    title: 'Einkauf erledigen',
    description: 'Hakt Gekauftes ab und hält den Kauftag fest. Entweder gekauft angeben (auch Dinge, die nicht auf der Liste standen) oder alles_ausser für "alles gekauft ausser …" (leere Liste = alles).',
    inputSchema: z.object({
      gekauft: z.array(z.object({
        name: z.string().trim().min(1).max(120).describe('Name oder ID von der Liste'),
        menge: z.number().int().min(1).max(10000).optional().describe('nur bei gezählten Inventar-Items: kommt zum Bestand dazu'),
      })).min(1).max(100).optional(),
      alles_ausser: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
      datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Kauftag JJJJ-MM-TT, Standard heute'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ gekauft, alles_ausser, datum }) => {
    if (!gekauft === !alles_ausser) return problem('Gib entweder gekauft oder alles_ausser an.');
    const day = datum || today();
    if (Number.isNaN(Date.parse(day)) || daysBetween(day, today()) < 0 || daysBetween(day, today()) > 365) return problem('Dieses Datum geht nicht.');
    const items = await store.items();
    const listed = items.filter((i) => i.onShoppingList);
    // Zuerst ID oder genauer Name, sonst ein eindeutiger Treffer
    const find = (wanted: string, among: Item[]): Item[] => {
      const exact = among.filter((i) => i.id === wanted || shoppingKey(i.name || '') === shoppingKey(wanted));
      return exact.length > 0 ? exact.slice(0, 1) : among.filter((i) => matchesQuery(i.name || '', wanted));
    };
    const unclear = (wanted: string, hits: Item[]) => problem(`Nichts abgehakt: „${wanted}“ ${hits.length > 0 ? `passt auf mehrere: ${hits.map((i) => i.name).join(', ')}` : 'steht nicht auf der Liste'}.`);

    const done = new Map<string, { name: string; item?: Item; menge?: number }>();
    if (alles_ausser) {
      const keep = new Set<string>();
      for (const wanted of alles_ausser) {
        const hits = find(wanted, listed);
        if (hits.length !== 1) return unclear(wanted, hits);
        keep.add(hits[0].id);
      }
      listed.filter((i) => !keep.has(i.id)).forEach((i) => done.set(i.id, { name: i.name || 'Item', item: i }));
    } else for (const { name, menge } of gekauft!) {
      const hits = find(name, listed);
      if (hits.length > 1) return unclear(name, hits);
      const item = hits[0] || items.find((i) => isListedInInventory(i) && (i.id === name || shoppingKey(i.name || '') === shoppingKey(name)));
      done.set(item?.id || shoppingKey(name), { name: item?.name || name, item, menge });
    }
    if (done.size === 0) return text('Auf der Liste steht nichts zum Abhaken.');

    await store.recordPurchases(day, [...done.values()].map(({ name, item, menge }) => {
      if (!item || item.shoppingOnly) return { name, item };
      const mode = getStockMode(item);
      const change: Record<string, unknown> = { onShoppingList: false };
      if (mode === 'level') change.stockLevel = 'full';
      const delta = mode === 'count' ? menge || 0 : 0;
      if (delta) change.quantity = (Number(item.quantity) || 0) + delta;
      return { name, item, change, delta };
    }));
    const left = listed.filter((i) => !done.has(i.id));
    return text(`Abgehakt (${done.size}): ${[...done.values()].map((d) => d.name).join(', ')}.\nNoch auf der Liste: ${left.map((i) => i.name).join(', ') || 'nichts'}.`);
  });

  server.registerTool('einkauf_zuruecknehmen', {
    title: 'Abhaken zurücknehmen',
    description: 'Macht ein Abhaken rückgängig, z.B. nach einem Hörfehler: entfernt den Kauftag und setzt es wieder auf die Liste. Eine erhöhte Menge danach mit item_aendern korrigieren.',
    inputSchema: z.object({ namen: z.array(z.string().trim().min(1).max(120)).min(1).max(100), datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Kauftag, Standard heute') }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ namen, datum }) => {
    const day = datum || today();
    const [items, log] = await Promise.all([store.items(), store.shoppingLog()]);
    const entries = namen.map((n) => log[shoppingKey(n)]);
    const missing = namen.filter((_, i) => !entries[i]?.dates?.includes(day));
    if (missing.length > 0) return problem(`Nichts geändert, an diesem Tag nicht gekauft: ${missing.join(', ')}.`);
    const names = entries.map((e) => e.name);
    await store.forgetPurchases(day, names);
    const notes: string[] = [];
    for (const name of names) {
      const item = items.find((i) => shoppingKey(i.name || '') === shoppingKey(name));
      if (!item) notes.push(name);
      else if (!item.onShoppingList) await store.updateItem(item.id, { onShoppingList: true, ...(getStockMode(item) === 'level' ? { stockLevel: 'low' } : {}) });
    }
    const createdAt = new Date().toISOString();
    if (notes.length > 0) await store.createItems(notes.map((name) => ({ name, shoppingOnly: true, onShoppingList: true, category: '', tags: [], quantity: 1, locationId: '', via: 'claude', createdAt })));
    return text(`Wieder auf der Liste: ${names.join(', ')}`);
  });

  server.registerTool('einkauf_rhythmus', {
    title: 'Einkaufsrhythmus setzen',
    description: 'Legt fest, alle wie viele Tage etwas gekauft wird. Schätze selbst aus Verlauf und Alltagswissen (z.B. Milch 7). Von Hand gesetzte bleiben, ausser die Person verlangt ausdrücklich eine Änderung.',
    inputSchema: z.object({
      eintraege: z.array(z.object({ name: z.string().trim().min(1).max(120), tage: z.number().int().min(0).max(MAX_RHYTHM).describe('0 = nie vorschlagen') })).min(1).max(100),
      auf_wunsch: z.boolean().optional().describe('true nur, wenn die Person diesen Rhythmus selbst genannt hat; gilt dann als von Hand gesetzt'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ eintraege, auf_wunsch }) => {
    const log = await store.shoppingLog();
    const locked = (name: string) => !auf_wunsch && log[shoppingKey(name)]?.rhythmBy === 'hand';
    const open = eintraege.filter((e) => !locked(e.name));
    if (open.length > 0) await store.setRhythms(open.map((e) => ({ name: log[shoppingKey(e.name)]?.name || e.name, rhythm: e.tage, rhythmBy: auf_wunsch ? 'hand' : 'ki' })));
    const kept = eintraege.filter((e) => locked(e.name));
    return text([
      open.length > 0 ? `Gesetzt: ${open.map((e) => `${e.name} ${e.tage === 0 ? 'nie vorschlagen' : rhythmText(e.tage)}`).join(', ')}` : 'Nichts geändert.',
      kept.length > 0 ? `Von Hand gesetzt, bleibt: ${kept.map((e) => e.name).join(', ')}` : '',
    ].filter(Boolean).join('\n'));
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
