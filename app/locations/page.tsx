"use client";

import { useState, useEffect, useMemo } from 'react';
import { db, storage } from '../../lib/firebase';
import { collection, getDocs, doc, query, getDoc, where, writeBatch } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'react-qr-code';
import { useWorkspace } from '../../context/WorkspaceContext';
import { compressImage } from '../../lib/image';
import { tryPrintLocationsNative } from '../../lib/brotherPrint';
import { buildLocationLabelUrl } from '../../lib/labelImage';
import { aerialUrl, childrenOf, isPlaced, moveToAerial, NOT_PLACED, pathTo, withDescendants, type Aerial, type Place, type RootMap } from '../../lib/places';
import { createPlace, loadPlaces, loadRootMap, saveRootMap, updatePlace } from '../../lib/placeStore';
import { matchesQuery } from '../../lib/search';
import AerialPicker from '../../components/AerialPicker';
import PlaceMapSection, { MAP_BUTTON } from '../../components/PlaceMapSection';

export default function LocationsManager() {
  const router = useRouter();
  const { workspaceId } = useWorkspace();
  const [printLoc, setPrintLoc] = useState<any>(null); 
  const [locations, setLocations] = useState<Place[]>([]);
  const [rootMap, setRootMap] = useState<RootMap>({});
  const [directCounts, setDirectCounts] = useState<Record<string, number>>({});
  const [showAerial, setShowAerial] = useState(false);
  const [filter, setFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [parentLocId, setParentLocId] = useState('');
  
  const [locCode, setLocCode] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);

  const [ownerName, setOwnerName] = useState('');
  const [brotherPrinter, setBrotherPrinter] = useState<any>(null);

  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchLocations = async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const [list, map, itemSnap] = await Promise.all([
        loadPlaces(workspaceId),
        loadRootMap(workspaceId),
        getDocs(collection(db, 'workspaces', workspaceId, 'items')),
      ]);
      setLocations(list);
      setRootMap(map);
      const counts: Record<string, number> = {};
      itemSnap.forEach(d => { const loc = d.data().locationId; if (loc) counts[loc] = (counts[loc] || 0) + 1; });
      setDirectCounts(counts);

      const settingsSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'settings', 'main'));
      if (settingsSnap.exists()) {
        setOwnerName(settingsSnap.data().ownerName || '');
        setBrotherPrinter(settingsSnap.data().brotherPrinter || null);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (workspaceId) {
      fetchLocations();
    }
  }, [workspaceId]); // Abhängigkeit hinzugefügt!

  const getHierarchicalLocations = () => {
    const buildTree = (parentId: string | null, depth: number): any[] => {
      let result: any[] = [];
      const children = childrenOf(locations, parentId);
      children.forEach(child => {
        result.push({ ...child, depth });
        result = result.concat(buildTree(child.id, depth + 1));
      });
      return result;
    };
    return buildTree(null, 0);
  };

  // Anzahl Items inklusive aller Unterorte
  const counts = useMemo(
    () => Object.fromEntries(locations.map(l => [l.id, withDescendants(locations, l.id).reduce((sum, id) => sum + (directCounts[id] || 0), 0)])),
    [locations, directCounts]
  );

  const changeRootMap = async (change: Partial<RootMap>) => {
    try {
      await saveRootMap(workspaceId!, change);
      setRootMap(prev => ({ ...prev, ...change }));
      return true;
    } catch {
      alert('Speichern hat nicht geklappt.');
      return false;
    }
  };

  const moveRootPins = async (position: (p: Place) => Pick<Place, 'mapX' | 'mapY'>) => {
    const moved = new Map(childrenOf(locations, null).filter(p => isPlaced(p, 'image')).map(p => [p.id, position(p)]));
    await Promise.all([...moved].map(([id, change]) => updatePlace(workspaceId!, id, change))).catch(() => {});
    setLocations(prev => prev.map(p => ({ ...p, ...moved.get(p.id) })));
  };

  const saveAerial = async (aerial: Aerial) => {
    const previous = rootMap.aerial;
    if (!await changeRootMap({ aerial, imageUrl: aerialUrl(aerial) })) return false;
    // Auf einem ganz anderen Bild stimmten die alten Punkte nicht mehr.
    await moveRootPins(p => previous ? moveToAerial({ mapX: p.mapX!, mapY: p.mapY! }, previous, aerial) : { mapX: null, mapY: null });
    return true;
  };

  const handleRootPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const original = e.target.files?.[0];
    e.target.value = '';
    if (!original || !workspaceId) return;
    try {
      const file = await compressImage(original);
      const fileRef = ref(storage, `workspaces/${workspaceId}/locations/${Date.now()}_${file.name}`);
      await uploadBytes(fileRef, file);
      if (await changeRootMap({ imageUrl: await getDownloadURL(fileRef), aerial: null }) && rootMap.aerial) {
        await moveRootPins(() => ({ mapX: null, mapY: null }));
      }
    } catch {
      alert('Hochladen hat nicht geklappt.');
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !workspaceId) return;
    
    setIsSaving(true);
    try {
      let imageUrl = "";
      if (imageFile) {
        const upload = await compressImage(imageFile);
        // FIX: Bild-Pfad in den Workspace-Ordner umgebogen!
        const fileRef = ref(storage, `workspaces/${workspaceId}/locations/${Date.now()}_${upload.name}`);
        await uploadBytes(fileRef, upload);
        imageUrl = await getDownloadURL(fileRef);
      }

      const created = await createPlace(workspaceId, {
        name: newName.trim(),
        parentId: parentLocId || null,
        imageUrl,
        ...(locCode.trim() ? { code: locCode.trim() } : {}),
      });

      // Direkt in den neuen Ort – dort will man meist gleich Items erfassen.
      router.push(`/locations/${created.id}`);
    } catch (e) {
      alert("Fehler beim Speichern");
    } finally {
      setIsSaving(false);
    }
  };

  // Inhalt und Unterorte rücken beim Löschen eine Ebene nach oben, statt an
  // einem Ort zu hängen, den es nicht mehr gibt.
  const handleDelete = async (loc: any) => {
    if (!workspaceId) return;
    try {
      const children = locations.filter(l => l.parentId === loc.id);
      const itemSnap = await getDocs(query(collection(db, 'workspaces', workspaceId, 'items'), where('locationId', '==', loc.id)));
      const parent = locations.find(l => l.id === loc.parentId);
      const parts = [
        itemSnap.size > 0 ? `${itemSnap.size} ${itemSnap.size === 1 ? 'Item' : 'Items'}` : '',
        children.length > 0 ? `${children.length} ${children.length === 1 ? 'Unterort' : 'Unterorte'}` : '',
      ].filter(Boolean);
      const consequence = parts.length > 0
        ? `\n\n${parts.join(' und ')} ${itemSnap.size + children.length === 1 ? 'kommt' : 'kommen'} nach ${parent ? `„${parent.name}“` : 'oben („Ohne Lagerort“ bzw. Haupt-Ort)'}.`
        : '';
      if (!confirm(`„${loc.name}“ wirklich löschen?${consequence}`)) return;

      const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [
        ...itemSnap.docs.map(d => (b: ReturnType<typeof writeBatch>) => { b.update(d.ref, { locationId: parent?.id || '', tagX: null, tagY: null }); }),
        ...children.map(c => (b: ReturnType<typeof writeBatch>) => { b.update(doc(db, 'workspaces', workspaceId, 'locations', c.id), { parentId: parent?.id || null, ...NOT_PLACED }); }),
        b => { b.delete(doc(db, 'workspaces', workspaceId, 'locations', loc.id)); },
      ];
      // Firestore erlaubt höchstens 500 Änderungen pro Paket.
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(op => op(batch));
        await batch.commit();
      }
      fetchLocations();
    } catch {
      alert('Löschen hat nicht geklappt.');
    }
  };

  // 🖨️ Lagerort-Etikett: nativ (Android-App) per Bluetooth, sonst Browser-Druck.
  const handlePrint = async (loc: any) => {
    const handled = await tryPrintLocationsNative(
      [{ id: loc.id, name: loc.name, code: loc.code }],
      ownerName,
      brotherPrinter,
      window.location.origin
    );
    if (handled) return;
    setPrintLoc(loc);
    setTimeout(() => { window.print(); }, 200);
  };

  // Verhindert das Rendern, bevor wir wissen, in welcher Werkstatt wir sind
  if (!workspaceId || loading) return <div className="min-h-screen bg-slate-50 p-8 text-center text-slate-500 font-medium">Lade Struktur...</div>;

  const hierarchicalLocs = getHierarchicalLocations();
  const visibleLocs = filter.trim() ? hierarchicalLocs.filter(l => matchesQuery(`${l.name} ${l.code || ''}`, filter)).map(l => ({ ...l, depth: 0, path: pathTo(locations, l.id).slice(0, -1).map(p => p.name).join(' › ') })) : hierarchicalLocs;

  return (
    <>
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 print:hidden">
      <div className="max-w-2xl mx-auto">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-2xl font-bold text-slate-800">Lagerorte</h1>
          <Link href="/" className="text-orange-600 font-medium hover:underline">← Dashboard</Link>
        </div>

        <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 mb-6">
          {!rootMap.imageUrl && !rootMap.hasPlan && (
            <div className="mb-1">
              <h2 className="font-bold text-slate-800">Deine Karte</h2>
              <p className="text-sm text-slate-600 mt-1">Nimm ein Luftbild Deines Grundstücks oder zeichne das Haus aus Rechtecken. Danach tippst Du Dich von Ort zu Ort.</p>
            </div>
          )}
          <PlaceMapSection
            workspaceId={workspaceId}
            parentId={null}
            title="Übersicht"
            source={rootMap}
            places={locations}
            counts={counts}
            onPlaces={setLocations}
            onSource={changeRootMap}
          >
            <button type="button" onClick={() => setShowAerial(true)} className={MAP_BUTTON}>🛰️ {rootMap.aerial ? 'Luftbild ändern' : 'Luftbild holen'}</button>
            <label className={MAP_BUTTON}>📷 Eigenes Bild<input type="file" accept="image/*" onChange={handleRootPhoto} className="hidden" /></label>
          </PlaceMapSection>
        </div>
        {showAerial && <AerialPicker initial={rootMap.aerial} onSave={saveAerial} onClose={() => setShowAerial(false)} />}

        <details className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 mb-8" open={locations.length === 0 || undefined}>
          <summary className="font-bold text-slate-800 cursor-pointer">+ Ort hinzufügen</summary>
          <form onSubmit={handleAddLocation} className="space-y-4 pt-4">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Name (z.B. Gestell 1)</label>
                <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full p-3 bg-white border border-slate-300 rounded-xl text-slate-900 font-bold outline-none focus:border-orange-500" required />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Label-Code (Optional)</label>
                <input type="text" value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="Wird auto-generiert..." className="w-full p-3 bg-white border border-slate-300 rounded-xl text-slate-900 outline-none font-mono text-sm focus:border-orange-500" />
              </div>
            </div>
            
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Steht innerhalb von...</label>
              <select value={parentLocId} onChange={(e) => setParentLocId(e.target.value)} className="w-full p-3 bg-white border border-slate-300 rounded-xl text-slate-900 font-bold outline-none focus:border-orange-500">
                <option value="">– nichts (Haupt-Ort) –</option>
                {hierarchicalLocs.map(loc => (
                  <option key={loc.id} value={loc.id}>
                    {'\u00A0\u00A0\u00A0'.repeat(loc.depth)}{loc.depth > 0 ? '↳ ' : ''}{loc.name}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Eigenes Foto</p>
<div className="flex gap-2">
  <label className="flex-1 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-3 rounded-lg text-center cursor-pointer hover:bg-slate-50 transition shadow-sm">
    📷 Kamera
    <input type="file" accept="image/*" capture="environment" onChange={(e) => e.target.files && setImageFile(e.target.files[0])} className="hidden" />
  </label>
  <label className="flex-1 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-3 rounded-lg text-center cursor-pointer hover:bg-slate-50 transition shadow-sm">
    🖼️ Galerie
    <input type="file" accept="image/*" onChange={(e) => e.target.files && setImageFile(e.target.files[0])} className="hidden" />
  </label>
</div>
            {imageFile && <p className="text-xs text-slate-600">✓ Foto gewählt</p>}

            <button type="submit" disabled={isSaving} className="w-full bg-slate-800 text-white font-bold py-3 rounded-xl hover:bg-slate-900 transition mt-2 shadow-sm disabled:opacity-50">
              {isSaving ? 'Speichere...' : 'Ort anlegen'}
            </button>
          </form>
        </details>

        <div className="space-y-3">
          <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider px-1">Deine Orte</h2>
          {hierarchicalLocs.length === 0 && (
             <p className="text-slate-400 text-sm italic px-1">Noch keine Lagerorte angelegt.</p>
          )}
          {locations.length > 6 && (
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="🔍 Ort suchen" aria-label="Ort suchen" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-orange-500" />
          )}
          {visibleLocs.map(loc => (
            <div key={loc.id} className="flex items-center bg-white p-3 rounded-xl border border-slate-200 shadow-sm relative overflow-hidden" style={{ marginLeft: `${Math.min(loc.depth, 4) * 14}px` }}>
              
              {loc.depth === 0 && <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-slate-800"></div>}
              

              <div className="w-12 h-12 rounded-lg bg-slate-100 flex-shrink-0 border border-slate-200 overflow-hidden mr-3 flex items-center justify-center text-xl">
                {loc.imageUrl ? <img src={loc.imageUrl} alt={loc.name} className="w-full h-full object-cover" /> : '🗄️'}
              </div>

              <Link href={`/locations/${loc.id}`} className="flex-1 min-w-0 py-1">
                <p className={`font-bold text-slate-800 break-words leading-snug ${loc.depth === 0 ? 'text-lg' : ''}`}>{loc.name}</p>
                <span className="text-xs text-slate-500">{loc.path ? `${loc.path} · ` : ''}{counts[loc.id]} {counts[loc.id] === 1 ? 'Item' : 'Items'}</span>
              </Link>

              <div className="flex shrink-0">
                <button onClick={() => handlePrint(loc)} className="text-slate-400 hover:text-slate-800 p-2 transition text-lg" title="Etikett drucken">🖨️</button>
                <button onClick={() => handleDelete(loc)} className="text-slate-300 hover:text-red-500 p-2 transition text-lg" title="Löschen">🗑️</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>

    <div className="hidden print:flex fixed inset-0 bg-white items-center justify-center">
      {printLoc && (
        <div className="text-center flex flex-col items-center justify-center" style={{ width: '62mm', height: '29mm' }}>
          <QRCode value={buildLocationLabelUrl(window.location.origin, printLoc.id)} size={64} level="M" />
          <p className="mt-1 text-sm font-bold uppercase tracking-widest text-black leading-none whitespace-nowrap overflow-hidden text-ellipsis w-full px-1">{printLoc.name}</p>
          <p className="text-[10px] font-mono text-black mt-0.5 leading-none">{printLoc.code}</p>
        </div>
      )}
    </div>
    </>
  );
}