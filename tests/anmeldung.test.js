// Prüft Zugriffsregeln, Werkstatt gründen, KI-Schlüssel und die Oberfläche gegen die
// Firebase-Emulatoren und eine laufende App (siehe .github/workflows/anmeldung.yml).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { getBytes, ref, uploadString } from 'firebase/storage';
import { chromium } from 'playwright';

const APP = 'http://127.0.0.1:3000';
const PROJECT = 'werkstatt-hub';
const ANNA = 'anna@example.com', BERT = 'bert@example.com', CARLA = 'carla@example.com';
const makeKey = (id) => `${id}.${randomBytes(24).toString('hex')}`;
const hash = (key) => createHash('sha256').update(key).digest('hex');
const oldKey = makeKey('alt-hq');
let env;

const as = (email, extra = {}) => env.authenticatedContext(email, { email, email_verified: true, ...extra });
const db = (email) => as(email).firestore();
const seed = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync('../firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('../storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
  });
  await env.clearFirestore();
  await seed(async (d) => {
    await setDoc(doc(d, 'workspaces/team'), { owner: ANNA, members: [ANNA, BERT] });
    await setDoc(doc(d, 'workspaces/team/items/i1'), { name: 'Hammer', createdAt: '2026-01-01' });
    await setDoc(doc(d, 'workspaces/team/settings/claude'), { keyHash: 'x' });
    await setDoc(doc(d, 'workspaces/alt-hq/items/i1'), { name: 'Altbestand-Säge', category: 'Handwerkzeug', createdAt: '2026-01-01', quantity: 1, locationId: '' });
    await setDoc(doc(d, 'workspaces/alt-hq/settings/claude'), { keyHash: hash(oldKey), createdAt: '2026-01-01' });
  });
});
after(() => env?.cleanup());

test('Regeln: Fremde und nicht Angemeldete kommen nirgends rein', async () => {
  const strangers = [env.unauthenticatedContext().firestore(), db(CARLA), as(ANNA, { email_verified: false }).firestore()];
  for (const d of strangers) {
    for (const path of ['workspaces/team', 'workspaces/team/items/i1', 'workspaces/team/settings/claude', 'workspaces/alt-hq/items/i1']) await assertFails(getDoc(doc(d, path)));
    await assertFails(getDocs(collection(d, 'workspaces/team/items')));
    await assertFails(getDocs(collection(d, 'workspaces')));
    await assertFails(setDoc(doc(d, 'workspaces/team/items/neu'), { name: 'x' }));
    await assertFails(setDoc(doc(d, 'workspaces/alt-hq'), { owner: CARLA, members: [CARLA] }));
    await assertFails(setDoc(doc(d, 'workspaces/team/keys/abc'), { person: CARLA, createdAt: 'x' }));
  }
});

test('Regeln: Mitglieder arbeiten, Gross- und Kleinschreibung der Adresse ist egal', async () => {
  for (const d of [db(BERT), db('Bert@Example.com')]) {
    await assertSucceeds(getDocs(collection(d, 'workspaces/team/items')));
    await assertSucceeds(addDoc(collection(d, 'workspaces/team/items/i1/movements'), { delta: 1 }));
    await assertSucceeds(setDoc(doc(d, 'workspaces/team/settings/main'), { ownerName: 'x' }, { merge: true }));
    const mine = await assertSucceeds(getDocs(query(collection(d, 'workspaces'), where('members', 'array-contains', BERT))));
    assert.deepEqual(mine.docs.map((x) => x.id), ['team']);
  }
});

test('Regeln: nur der Besitzer verwaltet Mitglieder', async () => {
  const team = (d) => doc(d, 'workspaces/team');
  await assertFails(updateDoc(team(db(BERT)), { members: arrayUnion(CARLA) }));
  await assertFails(updateDoc(team(db(BERT)), { owner: BERT }));
  await assertFails(updateDoc(team(db(ANNA)), { members: [BERT] }));
  await assertFails(updateDoc(team(db(ANNA)), { owner: BERT }));
  await assertFails(deleteDoc(team(db(ANNA))));
  await assertSucceeds(updateDoc(team(db(ANNA)), { members: arrayUnion(CARLA) }));
  await assertSucceeds(getDoc(doc(db(CARLA), 'workspaces/team/items/i1')));
  await assertSucceeds(updateDoc(team(db(ANNA)), { members: [ANNA, BERT] }));
  await assertFails(getDoc(doc(db(CARLA), 'workspaces/team/items/i1')));
});

test('Regeln: Schlüssel nur für sich selbst', async () => {
  await assertFails(setDoc(doc(db(BERT), 'workspaces/team/settings/claude'), { keyHash: 'y' }));
  await assertFails(deleteDoc(doc(db(BERT), 'workspaces/team/settings/claude')));
  await assertFails(setDoc(doc(db(BERT), 'workspaces/team/keys/k1'), { person: ANNA, createdAt: 'x' }));
  await assertSucceeds(setDoc(doc(db(BERT), 'workspaces/team/keys/k1'), { person: BERT, createdAt: 'x' }));
  await assertSucceeds(setDoc(doc(db(ANNA), 'workspaces/team/keys/k2'), { person: ANNA, createdAt: 'x' }));
  await assertFails(deleteDoc(doc(db(BERT), 'workspaces/team/keys/k2')));
  await assertSucceeds(deleteDoc(doc(db(ANNA), 'workspaces/team/keys/k1')));
});

test('Regeln: Fotos nur für Mitglieder', async () => {
  const file = (c) => ref(c.storage(), 'workspaces/team/items/foto.txt');
  await assertSucceeds(uploadString(file(as(BERT)), 'bild'));
  await assertSucceeds(getBytes(file(as(ANNA))));
  await assertFails(getBytes(file(as(CARLA))));
  await assertFails(uploadString(file(env.unauthenticatedContext()), 'bild'));
});

// Google-Anmeldung im Auth-Emulator
async function token(email) {
  const idToken = JSON.stringify({ sub: email, email, email_verified: true });
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: `id_token=${encodeURIComponent(idToken)}&providerId=google.com`, requestUri: APP, returnSecureToken: true }),
  });
  const body = await res.json();
  assert.ok(body.idToken, JSON.stringify(body));
  return body.idToken;
}
const found = async (id, bearer) => (await fetch(`${APP}/api/workspaces`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ id }) })).status;

test('Gründen: bestehende Werkstatt nur für den festgelegten Besitzer', async () => {
  assert.equal(await found('neu', 'falsch'), 401);
  assert.equal(await found('alt-hq', await token(BERT)), 403);
  assert.equal(await found('alt-hq', await token(ANNA)), 200);
  assert.equal(await found('alt-hq', await token(BERT)), 409);
  assert.equal(await found('neu', await token(BERT)), 200);
  assert.equal(await found('neu', await token(CARLA)), 409);
  assert.equal(await found('Böse/pfad', await token(CARLA)), 400);
});

async function ask(key, name = 'ueberblick', args = {}) {
  const res = await fetch(`${APP}/api/claude`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  return { status: res.status, body: await res.text() };
}

test('KI-Schlüssel: alter gilt weiter, persönlicher endet mit der Mitgliedschaft', async () => {
  const old = await ask(oldKey);
  assert.equal(old.status, 200);
  assert.match(old.body, /Insgesamt 1 Items/);
  assert.equal((await ask(makeKey('alt-hq'))).status, 401);

  const key = makeKey('team');
  await setDoc(doc(db(BERT), `workspaces/team/keys/${hash(key)}`), { person: BERT, createdAt: 'x' });
  assert.equal((await ask(key, 'items_erfassen', { items: [{ name: 'Zange', bestand: 'menge', menge: 1 }] })).status, 200);
  const saved = await getDocs(query(collection(db(ANNA), 'workspaces/team/items'), where('name', '==', 'Zange')));
  assert.equal(saved.docs[0]?.data().aiBy, BERT);
  await updateDoc(doc(db(ANNA), 'workspaces/team'), { members: [ANNA] });
  assert.equal((await ask(key)).status, 401);
});

const dayBefore = (n) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date(Date.now() - n * 86_400_000));
const shopping = async (id) => (await getDoc(doc(db(ANNA), `workspaces/${id}/settings/shopping`))).data()?.entries || {};
const onList = async (id) => (await getDocs(query(collection(db(ANNA), `workspaces/${id}/items`), where('onShoppingList', '==', true)))).docs.map((d) => d.data().name).sort();

async function kitchen(id) {
  const key = makeKey(id);
  await seed(async (d) => {
    await setDoc(doc(d, 'workspaces', id), { owner: ANNA, members: [ANNA] });
    await setDoc(doc(d, `workspaces/${id}/keys/${hash(key)}`), { person: ANNA, createdAt: 'x' });
    const note = (name) => ({ name, shoppingOnly: true, onShoppingList: true, category: '', tags: [], quantity: 1, locationId: '', createdAt: '2026-12-01' });
    await setDoc(doc(d, `workspaces/${id}/items/milch`), note('Milch'));
    await setDoc(doc(d, `workspaces/${id}/items/brot`), note('Brot'));
    await setDoc(doc(d, `workspaces/${id}/items/oel`), { name: 'Olivenöl', category: 'Lebensmittel', stockMode: 'level', stockLevel: 'low', onShoppingList: true, quantity: 1, locationId: '', tags: [], createdAt: '2026-12-01' });
    await setDoc(doc(d, `workspaces/${id}/items/reis`), { name: 'Reis', category: 'Lebensmittel', stockMode: 'count', quantity: 1, onShoppingList: false, locationId: '', tags: [], createdAt: '2026-12-01' });
    await setDoc(doc(d, `workspaces/${id}/settings/shopping`), { entries: {
      kaffee: { name: 'Kaffee', dates: [dayBefore(63), dayBefore(42), dayBefore(21)] },
      zucker: { name: 'Zucker', dates: [dayBefore(5)], rhythm: 60, rhythmBy: 'hand' },
    } });
  });
  return key;
}

test('Einkauf: vorbereiten, abhaken, zurücknehmen, Rhythmus', async () => {
  const key = await kitchen('kueche');
  const ready = (await ask(key, 'einkauf_vorbereiten')).body;
  assert.match(ready, /wieder fällig: Kaffee \(zuletzt vor 21 Tagen, alle 3 Wochen\)/);
  assert.match(ready, /Auf der Liste: .*Milch/);

  assert.match((await ask(key, 'einkauf_erledigen', { alles_ausser: ['Butter'] })).body, /steht nicht auf der Liste/);
  assert.deepEqual(await onList('kueche'), ['Brot', 'Milch', 'Olivenöl']);
  assert.match((await ask(key, 'einkauf_erledigen', { alles_ausser: ['Milch'] })).body, /Abgehakt \(2\)/);
  assert.deepEqual(await onList('kueche'), ['Milch']);
  assert.equal((await getDoc(doc(db(ANNA), 'workspaces/kueche/items/oel'))).data().stockLevel, 'full');
  assert.deepEqual((await shopping('kueche')).brot.dates, [dayBefore(0)]);

  await ask(key, 'einkauf_erledigen', { gekauft: [{ name: 'Reis', menge: 2 }, { name: 'Glühwein' }], datum: dayBefore(1) });
  assert.equal((await getDoc(doc(db(ANNA), 'workspaces/kueche/items/reis'))).data().quantity, 3);
  assert.deepEqual((await shopping('kueche')).gluehwein.dates, [dayBefore(1)]);

  await ask(key, 'einkauf_zuruecknehmen', { namen: ['Brot'] });
  assert.deepEqual(await onList('kueche'), ['Brot', 'Milch']);
  assert.deepEqual((await shopping('kueche')).brot.dates, []);

  await ask(key, 'einkauf_notieren', { eintraege: ['Reis', 'milch', 'Eier'] });
  assert.deepEqual(await onList('kueche'), ['Brot', 'Eier', 'Milch', 'Reis']);

  assert.match((await ask(key, 'einkauf_rhythmus', { eintraege: [{ name: 'Zucker', tage: 30 }, { name: 'Milch', tage: 7 }] })).body, /bleibt: Zucker/);
  let log = await shopping('kueche');
  assert.deepEqual([log.zucker.rhythm, log.milch.rhythm, log.milch.rhythmBy], [60, 7, 'ki']);
  await ask(key, 'einkauf_rhythmus', { eintraege: [{ name: 'Zucker', tage: 30 }], auf_wunsch: true });
  log = await shopping('kueche');
  assert.deepEqual([log.zucker.rhythm, log.zucker.rhythmBy, log.zucker.dates.length], [30, 'hand', 1]);
});

test('Oberfläche: Vorschlag übernehmen, abhaken, live mit der KI, Rhythmus übersteuern', async () => {
  const key = await kitchen('kueche-2');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const until = async (check) => { for (let i = 0; i < 40; i++) { if (await check()) return; await page.waitForTimeout(250); } assert.fail('Nicht gespeichert'); };
  try {
    await page.goto(APP);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Mit Google anmelden' }).click()]);
    await popup.waitForLoadState('load');
    await popup.getByText(ANNA).first().click();
    await page.getByRole('button', { name: 'kueche-2', exact: true }).click();
    await page.getByRole('button', { name: /Einkauf/ }).first().click();
    await page.getByText('zuletzt vor 21 Tagen, sonst alle 3 Wochen').waitFor();
    await page.screenshot({ path: 'einkauf.png', fullPage: true });
    await page.getByRole('button', { name: 'Kaffee auf die Liste' }).click();
    await until(async () => (await onList('kueche-2')).includes('Kaffee'));
    assert.equal(await page.getByRole('heading', { name: 'Kaffee', exact: true }).count(), 1);

    const buy = (name) => page.getByRole('link').filter({ has: page.getByRole('heading', { name, exact: true }) }).getByRole('button', { name: /Gekauft/ }).click();
    await buy('Milch');
    await until(async () => (await shopping('kueche-2')).milch?.dates?.length === 1);
    await page.getByRole('button', { name: 'Rückgängig' }).click();
    await page.getByRole('heading', { name: 'Milch', exact: true }).waitFor();
    await until(async () => (await shopping('kueche-2')).milch.dates.length === 0);

    await ask(key, 'einkauf_erledigen', { gekauft: [{ name: 'Brot' }] });
    await page.getByRole('heading', { name: 'Brot', exact: true }).waitFor({ state: 'detached' });

    await page.getByText('Einkaufsrhythmus ändern').click();
    await page.getByLabel('Rhythmus für Kaffee').selectOption('14');
    await until(async () => (await shopping('kueche-2')).kaffee.rhythm === 14);
    await page.getByLabel('Rhythmus für Kaffee').selectOption('auto');
    await until(async () => { const { kaffee } = await shopping('kueche-2'); return kaffee.rhythm === undefined && kaffee.dates.length === 3; });
  } catch (e) {
    console.log('Seite:', page.url(), await page.locator('body').innerText());
    throw e;
  } finally {
    await browser.close();
  }
});

const CALLBACK = 'https://ki.example.com/callback';
const post = (path, body, headers = {}) => fetch(`${APP}${path}`, { method: 'POST', headers, body });
const json = (path, body, headers = {}) => post(path, JSON.stringify(body), { 'Content-Type': 'application/json', ...headers });

async function startOAuth() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const registered = await json('/api/oauth/register', { client_name: 'Test-KI', redirect_uris: [CALLBACK] });
  assert.equal(registered.status, 201);
  return { verifier, challenge, client: (await registered.json()).client_id };
}
const redeem = (code, { client, verifier }, redirect = CALLBACK) =>
  post('/api/oauth/token', new URLSearchParams({ grant_type: 'authorization_code', code, client_id: client, redirect_uri: redirect, code_verifier: verifier }));

test('OAuth: Wegweiser, Zustimmung und Einlösen', async () => {
  const refused = await ask('');
  assert.equal(refused.status, 401);
  const res = await fetch(`${APP}/api/claude`, { method: 'POST', body: '{}' });
  const metadata = res.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1];
  const resource = await (await fetch(metadata)).json();
  assert.equal(resource.resource, `${APP}/api/claude`);
  const server = await (await fetch(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
  assert.equal(server.issuer, APP);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);

  for (const bad of ['http://ki.example.com/x', 'javascript:alert(1)', 'https://a.example.com/#x']) {
    assert.equal((await json('/api/oauth/register', { redirect_uris: [bad] })).status, 400);
  }

  await seed((d) => setDoc(doc(d, 'workspaces/oauth'), { owner: ANNA, members: [ANNA, BERT] }));
  const flow = await startOAuth();
  const approve = async (mail, change = {}) => json('/api/oauth/approve', { workspaceId: 'oauth', client: flow.client, redirect: CALLBACK, challenge: flow.challenge, state: 's1', ...change }, { Authorization: `Bearer ${mail ? await token(mail) : 'falsch'}` });
  assert.equal((await approve(null)).status, 401);
  assert.equal((await approve(CARLA)).status, 403);
  assert.equal((await approve(BERT, { redirect: 'https://fremd.example.com/' })).status, 400);
  assert.equal((await approve(BERT, { client: `${flow.client}x` })).status, 400);

  const url = new URL((await (await approve(BERT)).json()).redirect);
  assert.equal(url.origin + url.pathname, CALLBACK);
  assert.equal(url.searchParams.get('state'), 's1');
  assert.equal(url.searchParams.get('iss'), APP);
  const code = url.searchParams.get('code');
  assert.equal((await redeem(code, { ...flow, verifier: 'falsch' })).status, 400);
  assert.equal((await redeem(code, flow, 'https://fremd.example.com/')).status, 400);
  const done = await redeem(code, flow);
  assert.equal(done.status, 200);
  const { access_token: key } = await done.json();
  assert.equal((await redeem(code, flow)).status, 400);

  assert.equal((await ask(key)).status, 200);
  const keys = await getDocs(collection(db(ANNA), 'workspaces/oauth/keys'));
  assert.deepEqual(keys.docs.map((k) => [k.id, k.data().person, k.data().app]), [[hash(key), BERT, 'Test-KI']]);

  const late = new URL((await (await approve(BERT)).json()).redirect).searchParams.get('code');
  await updateDoc(doc(db(ANNA), 'workspaces/oauth'), { members: [ANNA] });
  assert.equal((await ask(key)).status, 401);
  assert.equal((await redeem(late, flow)).status, 400);
});

test('Oberfläche: KI per Anmeldung verbinden', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.route(`${CALLBACK}**`, (route) => route.fulfill({ body: 'zurück' }));
    const flow = await startOAuth();
    await page.goto(`${APP}/verbinden?${new URLSearchParams({ response_type: 'code', client_id: flow.client, redirect_uri: CALLBACK, code_challenge: flow.challenge, code_challenge_method: 'S256', state: 's2' })}`);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Mit Google anmelden' }).click()]);
    await popup.waitForLoadState('load');
    await popup.getByText(ANNA).first().click();
    await page.getByRole('button', { name: 'alt-hq', exact: true }).click();
    await page.getByText('„Test-KI“ verbinden?').waitFor();
    await page.screenshot({ path: 'verbinden.png', fullPage: true });
    await page.getByRole('button', { name: 'Verbinden', exact: true }).click();
    await page.waitForURL(`${CALLBACK}**`);
    const done = await redeem(new URL(page.url()).searchParams.get('code'), flow);
    assert.equal(done.status, 200);
    assert.match((await ask((await done.json()).access_token)).body, /Insgesamt 1 Items/);
    await page.goto(`${APP}/settings`);
    await page.getByText(/^Test-KI, anna@example.com/).waitFor();
  } catch (e) {
    console.log('Seite:', page.url(), await page.locator('body').innerText());
    throw e;
  } finally {
    await browser.close();
  }
});

// Der Auth-Emulator verschickt nichts, sondern hält die Links bereit.
async function mailLink(mail) {
  const { oobCodes } = await (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  return oobCodes.filter((c) => c.email === mail && c.requestType === 'EMAIL_SIGNIN').at(-1).oobLink;
}

test('Oberfläche: per Mail-Link anmelden, öffnen, einfügen, anderes Gerät', async () => {
  const DORA = 'dora@example.org';
  await seed((d) => setDoc(doc(d, 'workspaces/mail-hq'), { owner: ANNA, members: [ANNA, DORA] }));
  const browser = await chromium.launch();
  const device = async () => (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const request = async (page) => {
    await page.goto(`${APP}/settings`);
    await page.getByLabel('Mailadresse').fill('Dora@Example.org');
    await page.getByRole('button', { name: 'Link schicken' }).click();
    await page.getByText('Wir haben einen Link an').waitFor();
    return mailLink(DORA);
  };
  const open = (page) => page.getByRole('button', { name: 'mail-hq', exact: true }).click();
  let page;
  try {
    page = await device();
    const link = await request(page);
    await page.screenshot({ path: 'mail-link.png', fullPage: true });
    await page.goto(link);
    await open(page);
    await page.getByRole('button', { name: /dora@example.org abmelden/ }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('oobCode'), null);
    await page.reload();
    await page.getByRole('button', { name: /dora@example.org abmelden/ }).waitFor();

    page = await device();
    await page.goto(link);
    await page.getByLabel('Mailadresse').fill(DORA);
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await page.getByText('abgelaufen oder wurde schon benutzt').waitFor();

    page = await device();
    const pasted = await request(page);
    await page.getByLabel('Link aus der Mail').fill(pasted);
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await open(page);

    const fresh = await request(await device());
    page = await device();
    await page.goto(fresh);
    await page.getByLabel('Mailadresse').fill(DORA);
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await open(page);
  } catch (e) {
    console.log('Seite:', page.url(), await page.locator('body').innerText());
    throw e;
  } finally {
    await browser.close();
  }
});

test('Oberfläche: anmelden, öffnen, einladen, Schlüssel erstellen, abmelden', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const log = [];
  page.on('console', (m) => log.push(m.text()));
  page.on('pageerror', (e) => log.push(String(e)));
  try {
    await page.goto(`${APP}/settings`);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Mit Google anmelden' }).click()]);
    await popup.waitForLoadState('load');
    await popup.getByText(ANNA).first().click();
    await page.getByRole('button', { name: 'alt-hq', exact: true }).click();
    await page.getByLabel('Mailadresse').fill('Dora@Example.com');
    await page.getByRole('button', { name: 'Einladen' }).click();
    await page.getByText('dora@example.com ist eingeladen').waitFor();
    await page.getByRole('button', { name: 'Eigenen Schlüssel erstellen' }).click();
    const key = await page.getByLabel(/API-Schlüssel/).inputValue();
    assert.equal((await ask(key)).status, 200);
    await page.screenshot({ path: 'einstellungen.png', fullPage: true });
    await page.goto(APP);
    await page.getByText('Altbestand-Säge').first().waitFor();
    await page.goto(`${APP}/item/i1`);
    await page.getByRole('heading', { name: 'Altbestand-Säge' }).waitFor();
    await page.goto(`${APP}/settings`);
    await page.getByRole('button', { name: /abmelden/ }).click();
    await page.getByRole('button', { name: 'Mit Google anmelden' }).waitFor();
  } catch (e) {
    console.log('Seite:', await page.locator('body').innerText(), '\nKonsole:', log.join('\n'));
    throw e;
  } finally {
    await browser.close();
  }
});
