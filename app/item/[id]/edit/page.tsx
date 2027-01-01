"use client";

import { use, useEffect, useMemo, useState } from 'react';
import { db, storage } from '../../../../lib/firebase';
import { doc, getDoc, updateDoc, deleteDoc, setDoc, collection, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { resolveCategories, type CategoryConfig } from '../../../../lib/categories';
import { compressImage } from '../../../../lib/image';
import { getStockLevel, getStockMode } from '../../../../lib/stock';
import { useWorkspace } from '../../../../context/WorkspaceContext';
import LabelIconPicker from '../../../../components/LabelIconPicker';
import { labelDiameter, type LabelIcon } from '../../../../lib/labelText';
import { CategoryTags, EMPTY_STOCK, LocationSelect, StockFields, stockToFields, type StockValue } from '../../../../components/ItemFields';

const LABEL = 'block text-[11px] font-bold text-slate-500 uppercase mb-1';
const FIELD = 'w-full min-w-0 p-3 border border-slate-300 rounded-xl bg-white text-slate-900 outline-none focus:border-orange-500';
const FILE_BUTTON = 'flex-1 min-w-0 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-3 px-1 rounded-xl text-center cursor-pointer hover:bg-slate-50 transition';

export default function EditItem({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId } = useWorkspace();
  const router = useRouter();
  const { id } = use(params);

  const [name, setName] = useState('');
  const [ean, setEan] = useState('');
  const [locationId, setLocationId] = useState('');
  const [spotNote, setSpotNote] = useState('');
  const [tagX, setTagX] = useState<number | null>(null);
  const [tagY, setTagY] = useState<number | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [productUrl, setProductUrl] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const [stock, setStock] = useState<StockValue>(EMPTY_STOCK);
  const [labelIcon, setLabelIcon] = useState<LabelIcon | null>(null);
  const [onShoppingList, setOnShoppingList] = useState(false);

  const [showWarranty, setShowWarranty] = useState(false);
  const [price, setPrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [categories, setCategories] = useState<CategoryConfig[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [busy, setBusy] = useState<'link' | 'save' | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!workspaceId) return;
    (async () => {
      const [locSnap, settingsSnap, itemSnap] = await Promise.all([
        getDocs(collection(db, 'workspaces', workspaceId, 'locations')),
        getDoc(doc(db, 'workspaces', workspaceId, 'settings', 'main')),
        getDoc(doc(db, 'workspaces', workspaceId, 'items', id)),
      ]);
      const cats = resolveCategories(settingsSnap.data()?.categories);
      setLocations(locSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setCategories(cats);
      const data = itemSnap.data();
      if (!data) { setStatus('missing'); return; }
      setName(data.name || '');
      setEan(data.ean || '');
      setLocationId(data.locationId || '');
      setSpotNote(data.spotNote || '');
      setTagX(data.tagX ?? null);
      setTagY(data.tagY ?? null);
      setImageUrl(data.imageUrl || '');
      setProductUrl(data.productUrl || '');
      setCategoryId(cats.find((c) => c.name === data.category)?.id || '');
      setTags(data.tags || []);
      setAttributes(data.attributes || {});
      setStock({
        mode: getStockMode(data),
        level: getStockLevel(data),
        quantity: String(data.quantity ?? 1),
        minQuantity: data.minQuantity != null ? String(data.minQuantity) : '',
      });
      setLabelIcon(data.labelIcon || null);
      setOnShoppingList(!!data.onShoppingList);
      setPrice(data.price ? String(data.price) : '');
      setPurchaseDate(data.purchaseDate || '');
      setReceiptUrl(data.receiptUrl || '');
      setShowWarranty(!!(data.price || data.purchaseDate || data.receiptUrl));
      setStatus('ready');
    })().catch((e) => { console.error(e); setStatus('error'); });
  }, [id, workspaceId]);

  const preview = useMemo(() => (imageFile ? URL.createObjectURL(imageFile) : imageUrl), [imageFile, imageUrl]);
  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);

  const pickFile = (set: (f: File) => void) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) set(await compressImage(file));
  };

  const loadLink = async () => {
    setBusy('link');
    setMessage('');
    try {
      const res = await fetch('/api/fetch-meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: productUrl.trim() }) });
      const data = await res.json();
      if (res.ok && (data.title || data.imageUrl)) {
        if (data.title) setName(data.title);
        if (data.imageUrl) { setImageUrl(data.imageUrl); setImageFile(null); }
        setMessage('✓ Vom Shop übernommen.');
      } else setMessage('Der Shop gibt keine Daten heraus. Der Link wird trotzdem gespeichert.');
    } catch {
      setMessage('Der Shop ist nicht erreichbar. Der Link wird trotzdem gespeichert.');
    } finally {
      setBusy(null);
    }
  };

  const upload = async (folder: string, file: File) => {
    const fileRef = ref(storage, `workspaces/${workspaceId}/${folder}/${id}_${Date.now()}`);
    await uploadBytes(fileRef, file);
    return getDownloadURL(fileRef);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId || busy) return;
    if (!name.trim()) { setMessage('Gib eine Bezeichnung ein.'); return; }
    setBusy('save');
    setMessage('');
    try {
      const category = categories.find((c) => c.id === categoryId);
      const finalReceiptUrl = showWarranty && receiptFile ? await upload('receipts', receiptFile) : receiptUrl;
      const finalImageUrl = imageFile ? await upload('items', imageFile) : imageUrl;
      await updateDoc(doc(db, 'workspaces', workspaceId, 'items', id), {
        name: name.trim(),
        ean: ean.trim(),
        productUrl: productUrl.trim(),
        imageUrl: finalImageUrl,
        category: category?.name || '',
        tags,
        ...stockToFields(stock, onShoppingList),
        locationId,
        spotNote: spotNote.trim(),
        tagX,
        tagY,
        attributes,
        ...(labelIcon ? { labelIcon } : {}),
        shoppingOnly: false,
        price: showWarranty ? Number(price) || null : null,
        purchaseDate: showWarranty ? purchaseDate || null : null,
        receiptUrl: showWarranty ? finalReceiptUrl || null : null,
      });

      // Neue eigene Tags in die Bibliothek der Kategorie aufnehmen
      const newTags = category ? tags.filter((t) => !category.tags.includes(t)) : [];
      if (category && newTags.length > 0) {
        const updated = categories.map((c) => (c.id === category.id ? { ...c, tags: [...c.tags, ...newTags] } : c));
        await setDoc(doc(db, 'workspaces', workspaceId, 'settings', 'main'), { categories: updated }, { merge: true }).catch(() => {});
      }
      router.push(`/item/${id}`);
    } catch {
      setMessage('Speichern hat nicht geklappt. Versuch es nochmals.');
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!workspaceId || !window.confirm(`„${name}“ wirklich dauerhaft löschen?`)) return;
    try {
      await deleteDoc(doc(db, 'workspaces', workspaceId, 'items', id));
      router.push('/');
    } catch {
      setMessage('Löschen hat nicht geklappt.');
    }
  };

  const categoryName = categories.find((c) => c.id === categoryId)?.name || '';
  const selectedLoc = locations.find((l) => l.id === locationId);

  if (status !== 'ready' || !workspaceId) {
    return (
      <div className="min-h-screen bg-slate-50 p-8 text-center text-slate-500 font-medium">
        {status === 'missing' ? 'Dieses Item gibt es nicht mehr.' : status === 'error' ? 'Laden hat nicht geklappt.' : 'Lade Daten...'}
        {(status === 'missing' || status === 'error') && <Link href="/" className="block mt-4 text-orange-700 font-bold">← Dashboard</Link>}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 pb-16">
      <div className="max-w-xl mx-auto bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-200">
        <div className="flex justify-between items-center gap-3 mb-4">
          <h1 className="text-xl font-bold text-slate-800">Bearbeiten</h1>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={handleDelete} aria-label="Löschen" className="w-10 h-10 bg-red-50 rounded-full hover:bg-red-100">🗑️</button>
            <Link href={`/item/${id}`} aria-label="Abbrechen" className="w-10 h-10 flex items-center justify-center bg-slate-100 text-slate-600 rounded-full hover:bg-slate-200">✕</Link>
          </div>
        </div>

        <form onSubmit={handleSave} noValidate className="space-y-5">
          <div className="flex gap-3 items-center">
            <div className="w-16 h-16 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
              {preview ? <img src={preview} alt="Produkt" className="w-full h-full object-contain" /> : <span className="text-2xl opacity-50">📦</span>}
            </div>
            <div className="flex-1 min-w-0 flex gap-2">
              <label className={FILE_BUTTON}>📷 Foto<input type="file" accept="image/*" capture="environment" onChange={pickFile(setImageFile)} className="hidden" /></label>
              <label className={FILE_BUTTON}>🖼️ Galerie<input type="file" accept="image/*" onChange={pickFile(setImageFile)} className="hidden" /></label>
            </div>
          </div>

          <label className="block">
            <span className={LABEL}>Bezeichnung</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={FIELD + ' font-bold text-lg'} />
          </label>

          <LocationSelect locations={locations} value={locationId} onChange={(v) => { setLocationId(v); setSpotNote(''); setTagX(null); setTagY(null); }} />

          {locationId && (
            <label className="block">
              <span className={LABEL}>Stelle (optional)</span>
              <input type="text" value={spotNote} onChange={(e) => setSpotNote(e.target.value)} placeholder="z.B. oben links, 2. Fach" className={FIELD} />
            </label>
          )}

          {selectedLoc?.imageUrl && (
            <div>
              <span className={LABEL}>Position (aufs Foto tippen)</span>
              <div className="relative border-2 border-slate-200 rounded-lg overflow-hidden">
                <img
                  src={selectedLoc.imageUrl}
                  alt={selectedLoc.name}
                  className="w-full h-auto block cursor-crosshair"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setTagX(((e.clientX - rect.left) / rect.width) * 100);
                    setTagY(((e.clientY - rect.top) / rect.height) * 100);
                  }}
                />
                {tagX !== null && tagY !== null && (
                  <div className="absolute w-6 h-6 bg-red-600 border-2 border-white rounded-full shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${tagX}%`, top: `${tagY}%` }} />
                )}
              </div>
            </div>
          )}

          <CategoryTags
            categories={categories}
            categoryId={categoryId}
            tags={tags}
            attributes={attributes}
            onCategory={(c) => { setCategoryId(c?.id || ''); if (c?.autoOpenWarranty) setShowWarranty(true); }}
            onTags={setTags}
            onAttributes={setAttributes}
          />

          {!labelDiameter({ id, name, tags, category: categoryName, attributes }) && (
            <LabelIconPicker value={labelIcon} item={{ name, tags, category: categoryName }} onChange={setLabelIcon} />
          )}

          <StockFields value={stock} onChange={setStock} />

          <label className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
            <input type="checkbox" checked={onShoppingList} onChange={(e) => setOnShoppingList(e.target.checked)} className="w-5 h-5 accent-orange-600" />
            <span className="text-sm font-bold text-slate-700">Auf der Einkaufsliste</span>
          </label>

          <details className="bg-slate-50 rounded-xl border border-slate-200 p-3">
            <summary className="text-sm font-bold text-slate-700 cursor-pointer">Barcode-Nummer und Shop-Link</summary>
            <div className="space-y-3 pt-3">
              <input type="text" inputMode="numeric" aria-label="Barcode-Nummer" placeholder="Barcode-Nummer" value={ean} onChange={(e) => setEan(e.target.value)} className={FIELD + ' font-mono text-sm'} />
              <div className="flex gap-2">
                <input type="url" aria-label="Shop-Link" placeholder="https://www.galaxus.ch/…" value={productUrl} onChange={(e) => setProductUrl(e.target.value)} className={FIELD + ' text-sm flex-1'} />
                <button type="button" onClick={loadLink} disabled={!productUrl.trim() || busy !== null} className="shrink-0 bg-slate-800 text-white px-3 rounded-xl text-xs font-bold disabled:opacity-40">{busy === 'link' ? '…' : 'Laden'}</button>
              </div>
              <p className="text-[11px] text-slate-500">„Laden“ überschreibt Name und Bild mit den Daten vom Shop.</p>
            </div>
          </details>

          <label className="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" checked={showWarranty} onChange={(e) => setShowWarranty(e.target.checked)} className="w-5 h-5 accent-orange-600" />
            <span className="text-sm font-bold text-slate-700">Kaufdaten und Garantie</span>
          </label>

          {showWarranty && (
            <div className="bg-orange-50 p-3 rounded-xl border border-orange-200 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label><span className={LABEL}>Preis (CHF)</span><input type="number" inputMode="decimal" step="0.05" value={price} onChange={(e) => setPrice(e.target.value)} className={FIELD} /></label>
                <label><span className={LABEL}>Kaufdatum</span><input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className={FIELD} /></label>
              </div>
              <span className={LABEL}>Kassenbeleg {receiptFile ? '(neu gewählt)' : receiptUrl ? '(vorhanden)' : ''}</span>
              <div className="flex gap-2">
                <label className={FILE_BUTTON}>📷 Foto<input type="file" accept="image/*" capture="environment" onChange={pickFile(setReceiptFile)} className="hidden" /></label>
                <label className={FILE_BUTTON}>🖼️ Galerie<input type="file" accept="image/*" onChange={pickFile(setReceiptFile)} className="hidden" /></label>
              </div>
            </div>
          )}

          {message && <p role="status" className="text-sm font-medium text-slate-700 bg-slate-100 rounded-xl px-3 py-2">{message}</p>}
          <button type="submit" disabled={busy === 'save'} className="w-full bg-slate-900 text-white font-bold py-4 rounded-xl hover:bg-slate-800 disabled:opacity-50">
            {busy === 'save' ? 'Speichert…' : categoryId ? 'Speichern' : 'Speichern (bleibt in der Inbox)'}
          </button>
        </form>
      </div>
    </div>
  );
}
