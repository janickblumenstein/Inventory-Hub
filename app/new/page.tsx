"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { db, storage } from '../../lib/firebase';
import { collection, addDoc, getDoc, doc, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { resolveCategories, type CategoryConfig } from '../../lib/categories';
import { compressImage } from '../../lib/image';
import { getAiCode, recognizeItem } from '../../lib/ai';
import { useWorkspace } from '../../context/WorkspaceContext';
import CodeScanner from '../../components/CodeScanner';
import { CategoryTags, EMPTY_STOCK, LocationSelect, StockFields, stockToFields, type StockValue } from '../../components/ItemFields';

const SHOPS: Record<string, { name: string; urlPattern: string }> = {
  galaxus: { name: 'Galaxus', urlPattern: 'https://www.galaxus.ch/search?q=' },
  hornbach: { name: 'Hornbach', urlPattern: 'https://www.hornbach.ch/s/' },
  migros: { name: 'Migros', urlPattern: 'https://www.migros.ch/de/search?query=' },
  coop: { name: 'Coop', urlPattern: 'https://www.coop.ch/de/search/?text=' },
  brack: { name: 'Brack.ch', urlPattern: 'https://www.brack.ch/search?query=' },
  obi: { name: 'Obi', urlPattern: 'https://www.obi.ch/search/' },
};

export default function NewItem() {
  const router = useRouter();
  const { workspaceId } = useWorkspace();

  const [name, setName] = useState('');
  const [ean, setEan] = useState('');
  const [locationId, setLocationId] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [productUrl, setProductUrl] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const [stock, setStock] = useState<StockValue>(EMPTY_STOCK);
  const [onShoppingList, setOnShoppingList] = useState(false);

  const [categories, setCategories] = useState<CategoryConfig[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [shops, setShops] = useState<{ name: string; urlPattern: string }[]>([]);

  const [showScanner, setShowScanner] = useState(false);
  const [busy, setBusy] = useState<'photo' | 'ean' | 'link' | 'save' | null>(null);
  const [message, setMessage] = useState('');
  const topRef = useRef<HTMLDivElement>(null);
  // Zählt hoch, sobald das Formular geleert wird: späte Antworten zum vorigen Item ignorieren.
  const formId = useRef(0);

  useEffect(() => {
    const loc = new URLSearchParams(window.location.search).get('loc');
    if (loc) setLocationId(loc);
  }, []);

  useEffect(() => {
    if (!workspaceId) return;
    (async () => {
      const [locSnap, settingsSnap] = await Promise.all([
        getDocs(collection(db, 'workspaces', workspaceId, 'locations')),
        getDoc(doc(db, 'workspaces', workspaceId, 'settings', 'main')),
      ]);
      setLocations(locSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      const data = settingsSnap.data() || {};
      setCategories(resolveCategories(data.categories));
      setShops([
        ...(data.preferredShops || ['galaxus', 'hornbach', 'migros', 'coop']).map((k: string) => SHOPS[k]).filter(Boolean),
        ...(data.customShops || []),
      ]);
    })().catch(() => setMessage('Kategorien und Orte konnten nicht geladen werden.'));
  }, [workspaceId]);

  const preview = useMemo(() => (imageFile ? URL.createObjectURL(imageFile) : imageUrl), [imageFile, imageUrl]);
  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const original = e.target.files?.[0];
    e.target.value = '';
    if (!original) return;
    const form = formId.current;
    setMessage('');
    setBusy('photo');
    const file = await compressImage(original);
    if (form !== formId.current) return;
    setImageFile(file);
    if (!getAiCode()) { setBusy(null); return; }
    try {
      const found = await recognizeItem(file, { categories: categories.map((c) => c.name), tags: categories.flatMap((c) => c.tags) });
      if (form !== formId.current) return;
      if (!found) { setMessage('Auf dem Foto wurde nichts sicher erkannt.'); return; }
      // Nur Leeres füllen, Getipptes bleibt.
      setName((prev) => prev || found.name);
      setCategoryId((prev) => prev || categories.find((c) => c.name === found.category)?.id || '');
      setTags((prev) => (prev.length > 0 ? prev : found.tags));
      if (!found.countable) setStock((prev) => (prev === EMPTY_STOCK ? { ...prev, mode: 'level' } : prev));
      setMessage('✨ Aus dem Foto ausgefüllt. Bitte kurz prüfen.');
    } catch (err) {
      if (form === formId.current) setMessage((err as Error).message);
    } finally {
      if (form === formId.current) setBusy(null);
    }
  };

  const searchEan = async (code: string) => {
    const value = code.trim();
    if (!value) return;
    const form = formId.current;
    setBusy('ean');
    setMessage('');
    try {
      const res = await fetch('/api/search-ean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ean: value }) });
      const data = await res.json();
      if (form !== formId.current) return;
      if (res.ok && data.title) {
        setName((prev) => prev || data.title);
        if (data.imageUrl) setImageUrl((prev) => prev || data.imageUrl);
        if (data.url) setProductUrl((prev) => prev || data.url);
        setMessage('✓ Barcode gefunden.');
      } else setMessage('Barcode gespeichert, aber in keiner Datenbank gefunden. Gib den Namen selbst ein.');
    } catch {
      if (form === formId.current) setMessage('Barcode-Suche nicht erreichbar. Gib den Namen selbst ein.');
    } finally {
      if (form === formId.current) setBusy(null);
    }
  };

  const loadLink = async () => {
    const url = productUrl.trim();
    if (!url) return;
    const form = formId.current;
    setBusy('link');
    setMessage('');
    try {
      const res = await fetch('/api/fetch-meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const data = await res.json();
      if (form !== formId.current) return;
      if (res.ok && (data.title || data.imageUrl)) {
        if (data.title) setName(data.title);
        if (data.imageUrl) setImageUrl(data.imageUrl);
        setMessage('✓ Vom Shop übernommen.');
      } else setMessage('Der Shop gibt keine Daten heraus. Der Link wird trotzdem gespeichert.');
    } catch {
      if (form === formId.current) setMessage('Der Shop ist nicht erreichbar. Der Link wird trotzdem gespeichert.');
    } finally {
      if (form === formId.current) setBusy(null);
    }
  };

  const save = async (next: boolean) => {
    if (!workspaceId || busy === 'save') return;
    if (!name.trim() && !ean.trim() && !imageFile) {
      setMessage('Gib einen Namen ein oder mach ein Foto.');
      topRef.current?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    setBusy('save');
    try {
      let finalImageUrl = imageUrl;
      if (imageFile) {
        const imgRef = ref(storage, `workspaces/${workspaceId}/items/${Date.now()}_${imageFile.name}`);
        await uploadBytes(imgRef, imageFile);
        finalImageUrl = await getDownloadURL(imgRef);
      }
      await addDoc(collection(db, 'workspaces', workspaceId, 'items'), {
        name: name.trim() || (ean ? `Unbekannt (${ean})` : 'Unbenanntes Item'),
        ean: ean.trim(),
        productUrl: productUrl.trim(),
        imageUrl: finalImageUrl,
        category: categories.find((c) => c.id === categoryId)?.name || '',
        tags,
        ...stockToFields(stock, onShoppingList),
        locationId,
        tagX: null,
        tagY: null,
        attributes,
        createdAt: new Date().toISOString(),
      });
      if (!next) { router.push(locationId ? `/locations/${locationId}` : '/'); return; }
      formId.current += 1;
      const saved = name.trim() || 'Item';
      setName(''); setEan(''); setImageUrl(''); setImageFile(null); setProductUrl('');
      setTags([]); setAttributes({}); setStock(EMPTY_STOCK); setOnShoppingList(false);
      setMessage(`✓ ${saved} gespeichert. Ort und Kategorie bleiben fürs nächste stehen.`);
      setBusy(null);
      topRef.current?.scrollIntoView();
    } catch {
      setMessage('Speichern hat nicht geklappt. Versuch es nochmals.');
      setBusy(null);
    }
  };

  if (!workspaceId) return <div className="p-8 text-center text-slate-500">Lade...</div>;

  const photoButton = 'flex-1 min-w-0 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-3 px-1 rounded-xl text-center cursor-pointer hover:bg-slate-50 transition';
  const inboxHint = categoryId ? '' : ' (in die Inbox)';

  return (
    <div className="min-h-screen bg-slate-50 p-4 pb-16">
      <div ref={topRef} className="max-w-xl mx-auto bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-200">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-xl font-bold text-slate-800">Neues Item</h1>
          <Link href="/" aria-label="Schliessen" className="w-10 h-10 flex items-center justify-center bg-slate-100 text-slate-600 rounded-full hover:bg-slate-200">✕</Link>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); save(false); }} noValidate className="space-y-5">
          <div className="flex gap-3 items-center">
            <div className="w-16 h-16 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
              {preview ? <img src={preview} alt="Vorschau" className="w-full h-full object-contain" /> : <span className="text-2xl opacity-50">📦</span>}
            </div>
            <div className="flex-1 min-w-0 flex gap-2">
              <label className={photoButton}>📷 Foto<input type="file" accept="image/*" capture="environment" onChange={handlePhoto} className="hidden" /></label>
              <label className={photoButton}>🖼️ Galerie<input type="file" accept="image/*" onChange={handlePhoto} className="hidden" /></label>
              <button type="button" onClick={() => setShowScanner(!showScanner)} className={photoButton}>Barcode</button>
            </div>
          </div>

          {showScanner && (
            <div className="rounded-2xl overflow-hidden">
              <CodeScanner onScan={(code) => { setShowScanner(false); setEan(code); searchEan(code); }} />
            </div>
          )}

          {(message || (busy && busy !== 'save')) && (
            <p role="status" className="text-sm font-medium text-slate-700 bg-slate-100 rounded-xl px-3 py-2">
              {busy === 'photo' ? 'Foto wird ausgewertet…' : busy === 'ean' ? 'Barcode wird gesucht…' : busy === 'link' ? 'Shop wird abgefragt…' : message}
            </p>
          )}

          <label className="block">
            <span className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Bezeichnung</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="z.B. Makita Flex" autoComplete="off" className="w-full min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-bold text-lg focus:border-orange-500" />
          </label>

          <LocationSelect locations={locations} value={locationId} onChange={setLocationId} />

          <CategoryTags
            categories={categories}
            categoryId={categoryId}
            tags={tags}
            attributes={attributes}
            onCategory={(c) => setCategoryId(c?.id || '')}
            onTags={(next) => {
              const added = next.find((t) => !tags.includes(t));
              if (added && !name.trim()) setName(added);
              setTags(next);
            }}
            onAttributes={setAttributes}
          />

          <StockFields value={stock} onChange={setStock} />

          <label className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
            <input type="checkbox" checked={onShoppingList} onChange={(e) => setOnShoppingList(e.target.checked)} className="w-5 h-5 accent-orange-600" />
            <span className="text-sm font-bold text-slate-700">Auf die Einkaufsliste</span>
          </label>

          <details className="bg-slate-50 rounded-xl border border-slate-200 p-3">
            <summary className="text-sm font-bold text-slate-700 cursor-pointer">Barcode-Nummer und Shop-Link</summary>
            <div className="space-y-3 pt-3">
              <div className="flex gap-2">
                <input type="text" inputMode="numeric" aria-label="Barcode-Nummer" value={ean} onChange={(e) => setEan(e.target.value)} placeholder="Barcode-Nummer" className="flex-1 min-w-0 p-2.5 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none font-mono text-sm focus:border-orange-500" />
                <button type="button" onClick={() => searchEan(ean)} disabled={!ean.trim() || busy !== null} className="shrink-0 bg-slate-800 text-white px-3 rounded-xl text-xs font-bold disabled:opacity-40">Suchen</button>
              </div>
              <div className="flex gap-2">
                <input type="url" aria-label="Shop-Link" value={productUrl} onChange={(e) => setProductUrl(e.target.value)} placeholder="https://www.galaxus.ch/…" className="flex-1 min-w-0 p-2.5 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none text-sm focus:border-orange-500" />
                <button type="button" onClick={loadLink} disabled={!productUrl.trim() || busy !== null} className="shrink-0 bg-slate-800 text-white px-3 rounded-xl text-xs font-bold disabled:opacity-40">Laden</button>
              </div>
              {name.trim() && (
                <div className="flex flex-wrap gap-1.5">
                  {shops.map((s) => (
                    <a key={s.name} href={`${s.urlPattern}${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" className="text-xs px-2.5 py-1.5 rounded-lg font-bold bg-white text-slate-600 border border-slate-300">🔍 {s.name}</a>
                  ))}
                </div>
              )}
            </div>
          </details>

          <div className="space-y-2">
            <button type="submit" disabled={busy === 'save'} className="w-full bg-slate-900 text-white font-bold py-4 rounded-xl hover:bg-slate-800 disabled:opacity-50">
              {busy === 'save' ? 'Speichert…' : `Speichern${inboxHint}`}
            </button>
            <button type="button" onClick={() => save(true)} disabled={busy === 'save'} className="w-full bg-orange-50 text-orange-800 font-bold py-3 rounded-xl border border-orange-200 hover:bg-orange-100 disabled:opacity-50">
              Speichern und nächstes erfassen
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
