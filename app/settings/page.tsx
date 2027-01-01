"use client";

import { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from 'firebase/firestore';
import Link from 'next/link';
import ClaudeConnection from '../../components/ClaudeConnection';
import Members from '../../components/Members';
import { checkAi, getAiCode, setAiCode } from '../../lib/ai';
import { DEFAULT_CATEGORIES, resolveCategories, type CategoryConfig } from '../../lib/categories';
import { LOGIN_REQUIRED } from '../../lib/login';
import { useWorkspace } from '../../context/WorkspaceContext';
import { isNativePrintAvailable, searchPrinters, getNativeStatus, requestBluetoothPermissions, type BrotherPrinterConfig } from '../../lib/brotherPrint';

// 🛒 DAS SHOP-LEXIKON
const SUPPORTED_SHOPS: Record<string, { name: string, style: string }> = {
  galaxus: { name: 'Galaxus', style: 'text-blue-500 border-blue-200 bg-blue-50' },
  hornbach: { name: 'Hornbach', style: 'text-orange-500 border-orange-200 bg-orange-50' },
  migros: { name: 'Migros', style: 'text-orange-500 border-orange-200 bg-orange-50' },
  coop: { name: 'Coop', style: 'text-red-500 border-red-200 bg-red-50' },
  brack: { name: 'Brack.ch', style: 'text-yellow-600 border-yellow-200 bg-yellow-50' },
  obi: { name: 'Obi', style: 'text-orange-500 border-orange-200 bg-orange-50' }
};

const WORKSHOP_ICONS = ['📦', '🔨', '🔌', '🔩', '🌿', '🪚', '🪜', '🧰', '🧹', '🛢️', '💡', '🔋', '⚙️', '🗜️', '🪛', '🔧', '🪓', '🚿', '📐', '✏️', '🖌️', '🪣', '🔒', '🧪'];

export default function SettingsPage() {
  const { workspaceId } = useWorkspace();
  const [ownerName, setOwnerName] = useState('');
  const [categories, setCategories] = useState<CategoryConfig[]>([]);
  
  // 🛒 NEU: State für die ausgewählten Standard-Shops
  const [preferredShops, setPreferredShops] = useState<string[]>([]);
  
  // 🛒 NEU: Eigene Shops des Users (Jetzt richtig innerhalb der Komponente platziert!)
  const [customShops, setCustomShops] = useState<{id: string, name: string, urlPattern: string}[]>([]);
  const [newShopName, setNewShopName] = useState('');
  const [newShopUrl, setNewShopUrl] = useState('');
  
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState('');

  // 🖨️ Brother-Etikettendrucker (nur in der Android-App relevant)
  const [brotherPrinter, setBrotherPrinter] = useState<BrotherPrinterConfig>({
    model: 'PT_P710BT',
    labelName: 'W24',
    port: 'BLUETOOTH',
    channelInfo: '',
    labelLengthMm: 60,
  });
  const [isSearchingPrinter, setIsSearchingPrinter] = useState(false);
  const [printerStatus, setPrinterStatus] = useState<{ native: boolean; pluginFound: boolean } | null>(null);

  // Diagnose: erst nach dem Mounten prüfen (window/Capacitor vorhanden).
  useEffect(() => { setPrinterStatus(getNativeStatus()); }, []);

  const [aiCode, setAiCodeState] = useState('');
  const [aiMessage, setAiMessage] = useState('');
  useEffect(() => { setAiCodeState(getAiCode()); }, []);

  const handleSaveAiCode = async () => {
    setAiCode(aiCode);
    if (!aiCode.trim()) { setAiMessage('Bilderkennung auf diesem Gerät ausgeschaltet.'); return; }
    setAiMessage('Prüfe…');
    setAiMessage({
      'ready': '✓ Bereit.',
      'wrong-code': 'Dieser Code stimmt nicht.',
      'not-configured': 'Auf dem Server fehlen noch GEMINI_API_KEY und AI_ACCESS_CODE.',
      'offline': 'Der Server ist nicht erreichbar.',
    }[await checkAi()]);
  };

  // Formular-States
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newIcon, setNewIcon] = useState('📦');
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLendable, setNewLendable] = useState(true);
  const [newAutoWarranty, setNewAutoWarranty] = useState(false);
  const [newAttributes, setNewAttributes] = useState('');
  const [newTags, setNewTags] = useState('');

  useEffect(() => {
    if (!workspaceId) return;
    const fetchSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'workspaces', workspaceId, 'settings', 'main'));
        if (snap.exists()) {
          const data = snap.data();
          setOwnerName(data.ownerName || '');
          if (data.brotherPrinter) setBrotherPrinter(data.brotherPrinter);
          setPreferredShops(data.preferredShops || ['galaxus', 'hornbach', 'migros', 'coop']);
          setCustomShops(data.customShops || []);

          setCategories(resolveCategories(data.categories));
        } else {
          setCategories(DEFAULT_CATEGORIES);
          setPreferredShops(['galaxus', 'hornbach', 'migros', 'coop']);
        }
      } catch (error) {
        console.error("Fehler beim Laden:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [workspaceId]);

  const saveSettings = async (updatedCategories = categories) => {
    setIsSaving(true);
    try {
      await setDoc(doc(db, 'workspaces', workspaceId!, 'settings', 'main'), {
        ownerName,
        // Firestore akzeptiert kein undefined -> leere Länge als Default speichern
        brotherPrinter: { ...brotherPrinter, labelLengthMm: brotherPrinter.labelLengthMm || 60 },
        preferredShops,
        customShops,
        categories: updatedCategories
      }, { merge: true });
      
      setToast('✅ Erfolgreich gespeichert!');
      setTimeout(() => setToast(''), 3000);
    } catch (error) {
      alert("Fehler beim Speichern");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSearchPrinter = async () => {
    const status = getNativeStatus();
    setPrinterStatus(status);
    if (!status.native) {
      alert('🔎 Die Druckersuche funktioniert nur in der Android-App. Im PC-Browser bitte die MAC-Adresse manuell eintragen.');
      return;
    }
    if (!status.pluginFound) {
      alert('⚠️ Das Brother-Plugin wurde nicht gefunden. Wurde nach dem Einbinden `npx cap sync` ausgeführt und die App neu gebaut? (Details unter „Status" in dieser Sektion.)');
      return;
    }
    if (!isNativePrintAvailable()) return;
    setIsSearchingPrinter(true);
    try {
      // Erst die Bluetooth-Laufzeitrechte anfordern – ohne sie bleibt die Suche leer.
      const perm = await requestBluetoothPermissions();
      if (perm === 'unavailable') {
        alert('ℹ️ Für die automatische Berechtigungs-Abfrage fehlt das Plugin `cordova-plugin-android-permissions`. Bitte installieren (siehe CAPACITOR.md, Schritt 2b) – dann erscheint der Android-Dialog.');
      } else if (perm === 'denied') {
        alert('⚠️ Bluetooth-Berechtigung wurde nicht erteilt. Ohne sie findet die Suche keinen Drucker. Bitte beim Nachfragen auf „Zulassen" tippen.');
      }

      const found = await searchPrinters(brotherPrinter.port);
      if (found.length === 0) {
        alert('Kein Drucker gefunden. Ist der Cube eingeschaltet und in den Bluetooth-Einstellungen gekoppelt?');
      } else {
        const p = found[0];
        setBrotherPrinter(prev => ({
          ...prev,
          channelInfo: p.macAddress || p.ipAddress || p.channelInfo || prev.channelInfo,
          model: p.model || prev.model,
        }));
        alert(`✅ Gefunden: ${p.modelName || p.model || 'Drucker'} (${p.macAddress || p.ipAddress || '?'})`);
      }
    } finally {
      setIsSearchingPrinter(false);
    }
  };

  const toggleShop = (shopKey: string) => {
    setPreferredShops(prev => 
      prev.includes(shopKey) ? prev.filter(k => k !== shopKey) : [...prev, shopKey]
    );
  };

  // Items speichern ihre Kategorie als Namen: beim Umbenennen müssen sie mitziehen.
  const renameCategoryOnItems = async (from: string, to: string) => {
    const snap = await getDocs(query(collection(db, 'workspaces', workspaceId!, 'items'), where('category', '==', from)));
    for (let i = 0; i < snap.docs.length; i += 450) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 450).forEach(d => batch.update(d.ref, { category: to }));
      await batch.commit();
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    
    const attrArray = newAttributes.split(',').map(a => a.trim()).filter(a => a.length > 0);
    const tagsArray = newTags.split(',').map(t => t.trim()).filter(t => t.length > 0);
    
    const catData: CategoryConfig = {
      id: editingId || (newName.trim().toLowerCase().replace(/[^a-z0-9]/g, '-') + Date.now().toString()),
      icon: newIcon.trim() || '📦',
      name: newName.trim(),
      lendable: newLendable,
      autoOpenWarranty: newAutoWarranty,
      attributes: attrArray,
      tags: tagsArray
    };

    if (categories.some(c => c.id !== editingId && c.name === catData.name)) {
      alert(`Die Kategorie „${catData.name}“ gibt es schon.`);
      return;
    }
    const previous = categories.find(c => c.id === editingId);
    if (previous && previous.name !== catData.name) {
      try {
        await renameCategoryOnItems(previous.name, catData.name);
      } catch {
        alert('Umbenennen hat nicht geklappt. Versuch es nochmals.');
        return;
      }
    }

    let updated;
    if (editingId) {
      updated = categories.map(c => c.id === editingId ? catData : c);
    } else {
      updated = [...categories, catData];
    }

    setCategories(updated);
    saveSettings(updated);
    resetForm();
  };

  const editCategory = (cat: CategoryConfig) => {
    setEditingId(cat.id);
    setNewIcon(cat.icon);
    setNewName(cat.name);
    setNewLendable(cat.lendable);
    setNewAutoWarranty(cat.autoOpenWarranty);
    setNewAttributes(cat.attributes ? cat.attributes.join(', ') : '');
    setNewTags(cat.tags ? cat.tags.join(', ') : '');
    setShowIconPicker(false);
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  };

  const resetForm = () => {
    setEditingId(null);
    setNewIcon('📦');
    setNewName('');
    setNewLendable(true);
    setNewAutoWarranty(false);
    setNewAttributes('');
    setNewTags('');
    setShowIconPicker(false);
  };

  const deleteCategory = async (id: string) => {
    const cat = categories.find(c => c.id === id);
    if (!cat || !workspaceId) return;
    try {
      const snap = await getDocs(query(collection(db, 'workspaces', workspaceId, 'items'), where('category', '==', cat.name)));
      const consequence = snap.size > 0 ? `\n\n${snap.size} ${snap.size === 1 ? 'Item wandert' : 'Items wandern'} zurück in die Inbox.` : '';
      if (!confirm(`Kategorie „${cat.name}“ wirklich löschen?${consequence}`)) return;
      if (snap.size > 0) await renameCategoryOnItems(cat.name, '');
    } catch {
      alert('Löschen hat nicht geklappt.');
      return;
    }
    const updated = categories.filter(c => c.id !== id);
    setCategories(updated);
    saveSettings(updated);
  };

  const restoreDefaults = () => {
    if(confirm("Möchtest du alle Kategorien auf die Standard-Bibliothek zurücksetzen? Deine eigenen Anpassungen gehen verloren!")) {
      setCategories(DEFAULT_CATEGORIES);
      saveSettings(DEFAULT_CATEGORIES);
    }
  };

  if (loading) return <div className="p-8 text-center text-slate-500 font-medium">Lade Werkstatt-Daten...</div>;

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 pb-32">
      <div className="max-w-3xl mx-auto">
        
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-2xl font-bold text-slate-800">⚙️ Zentrale Einstellungen</h1>
          <Link href="/" className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 text-slate-500 rounded-full hover:bg-slate-100 transition shadow-sm">
            ✖️
          </Link>
        </div>

        {toast && (
          <div className="mb-6 bg-green-100 border border-green-200 text-green-800 px-4 py-3 rounded-xl text-center font-bold text-sm animate-fade-in shadow-sm">
            {toast}
          </div>
        )}

        {/* ALLGEMEIN */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8">
          <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Besitzer & Etiketten</h2>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-slate-500 mb-1">Eigentümer (steht auf Verleih-Etiketten)</label>
              <input type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="z.B. ShedSync HQ oder Janick" className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none font-medium text-slate-800 focus:border-orange-500 transition" />
            </div>
          </div>
          {!LOGIN_REQUIRED && <p className="text-sm text-slate-600 mt-4">Name der Werkstatt (zum Anmelden auf anderen Geräten): <strong className="text-slate-900 select-all">{workspaceId}</strong></p>}
        </div>

        {/* 🖨️ ETIKETTENDRUCKER */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-1">🖨️ Etikettendrucker (Brother)</h2>
            <p className="text-xs text-slate-500">Für den Direktdruck per Bluetooth in der Android-App. Im PC-/iPhone-Browser wird stattdessen der normale Druckdialog genutzt.</p>
          </div>

          {/* Diagnose-Status */}
          {printerStatus && (
            <div className="mb-4 flex flex-wrap gap-2 text-[11px] font-bold">
              <span className={`px-2 py-1 rounded border ${printerStatus.native ? 'bg-green-50 text-green-700 border-green-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                {printerStatus.native ? '✅ Läuft in der App' : '🌐 Läuft im Browser'}
              </span>
              {printerStatus.native && (
                <span className={`px-2 py-1 rounded border ${printerStatus.pluginFound ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                  {printerStatus.pluginFound ? '✅ Brother-Plugin gefunden' : '❌ Brother-Plugin NICHT gefunden'}
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Modell</label>
              <input
                type="text"
                value={brotherPrinter.model}
                onChange={(e) => setBrotherPrinter({ ...brotherPrinter, model: e.target.value })}
                placeholder="z.B. PT_P710BT"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none font-mono text-sm text-slate-800 focus:border-orange-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Tape / Label-Größe</label>
              <input
                type="text"
                value={brotherPrinter.labelName}
                onChange={(e) => setBrotherPrinter({ ...brotherPrinter, labelName: e.target.value })}
                placeholder="z.B. W24 (= 24mm)"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none font-mono text-sm text-slate-800 focus:border-orange-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Verbindung</label>
              <select
                value={brotherPrinter.port}
                onChange={(e) => setBrotherPrinter({ ...brotherPrinter, port: e.target.value as BrotherPrinterConfig['port'] })}
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none text-sm font-medium text-slate-800 focus:border-orange-500"
              >
                <option value="BLUETOOTH">Bluetooth</option>
                <option value="NET">WLAN</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">MAC-Adresse / IP</label>
              <input
                type="text"
                value={brotherPrinter.channelInfo}
                onChange={(e) => setBrotherPrinter({ ...brotherPrinter, channelInfo: e.target.value })}
                placeholder="z.B. AB:CD:EF:12:34:56"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none font-mono text-sm text-slate-800 focus:border-orange-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Max. Etikettenlänge (mm)</label>
              <input
                type="number"
                min={30}
                max={200}
                placeholder="60"
                value={brotherPrinter.labelLengthMm ?? ''}
                onChange={(e) => setBrotherPrinter({
                  ...brotherPrinter,
                  labelLengthMm: e.target.value === '' ? undefined : Number(e.target.value),
                })}
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none font-mono text-sm text-slate-800 focus:border-orange-500"
              />
              <p className="text-[9px] text-slate-400 mt-1">Obergrenze – das Etikett wird nur so lang wie der Inhalt.</p>
            </div>
          </div>

          <label className="mt-4 flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={brotherPrinter.textOnLabel !== false}
              onChange={(e) => setBrotherPrinter({ ...brotherPrinter, textOnLabel: e.target.checked })}
              className="w-4 h-4 rounded text-orange-500"
            />
            <span className="text-sm font-bold text-slate-700">Text auf Etiketten drucken</span>
            <span className="text-[10px] text-slate-400">(aus = nur QR-Code, minimales Tape · Verleih-Etiketten haben immer Text)</span>
          </label>

          <button
            type="button"
            onClick={handleSearchPrinter}
            disabled={isSearchingPrinter}
            className="mt-4 w-full sm:w-auto bg-slate-800 text-white font-bold px-4 py-3 rounded-xl hover:bg-slate-700 transition disabled:opacity-50"
          >
            {isSearchingPrinter ? '🔎 Suche…' : '🔎 Drucker suchen'}
          </button>
        </div>

        <Members />
        {workspaceId && <ClaudeConnection workspaceId={workspaceId} />}

        {/* ✨ BILDERKENNUNG */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8">
          <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-1">✨ Bilderkennung (Gemini)</h2>
          <p className="text-xs text-slate-500 mb-4">Füllt neue Items aus einem Foto aus und erkennt den Inhalt eines Lagerorts. Das Foto geht dafür an Google. Der Code gilt nur auf diesem Gerät.</p>
          <div className="flex gap-2">
            <input type="password" aria-label="Zugangscode" autoComplete="off" value={aiCode} onChange={(e) => setAiCodeState(e.target.value)} placeholder="Zugangscode" className="flex-1 min-w-0 p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none text-sm text-slate-800 focus:border-orange-500" />
            <button type="button" onClick={handleSaveAiCode} className="shrink-0 bg-slate-800 text-white font-bold px-4 rounded-xl">Prüfen</button>
          </div>
          {aiMessage && <p role="status" className="text-sm font-medium text-slate-700 mt-2">{aiMessage}</p>}
        </div>

        {/* 🛒 ONLINE-SHOPS */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-1">🔍 Online-Shops & Einkaufsliste</h2>
            <p className="text-xs text-slate-500">Wähle, welche Shops dir im Massenscanner zum Suchen und für die Einkaufsliste angeboten werden.</p>
          </div>
          
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {Object.keys(SUPPORTED_SHOPS).map((shopKey) => {
              const shop = SUPPORTED_SHOPS[shopKey];
              const isActive = preferredShops.includes(shopKey);
              
              return (
                <label 
                  key={shopKey} 
                  className={`flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all ${
                    isActive ? shop.style : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-50'
                  }`}
                >
                  <span className={`text-sm font-bold ${isActive ? '' : 'grayscale'}`}>{shop.name}</span>
                  <input 
                    type="checkbox" 
                    className="w-4 h-4 rounded text-orange-500 border-slate-300 focus:ring-orange-500"
                    checked={isActive} 
                    onChange={() => toggleShop(shopKey)} 
                  />
                </label>
              );
            })}
          </div>

          {/* EIGENE SHOPS HINZUFÜGEN */}
          <div className="mt-6 border-t border-slate-200 pt-6">
            <h3 className="text-sm font-bold text-slate-600 mb-3">➕ Eigenen Shop hinzufügen</h3>
            <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-center">
              <input 
                type="text" 
                placeholder="Name (z.B. Jumbo)" 
                value={newShopName}
                onChange={(e) => setNewShopName(e.target.value)}
                className="w-full sm:w-1/3 p-3 bg-slate-50 text-slate-900 placeholder-slate-400 border border-slate-200 rounded-xl outline-none text-sm focus:border-orange-500"
              />
              <input 
                type="url" 
                placeholder="Such-URL (z.B. https://jumbo.ch/search?q=)" 
                value={newShopUrl}
                onChange={(e) => setNewShopUrl(e.target.value)}
                className="w-full sm:flex-1 p-3 bg-slate-50 text-slate-900 placeholder-slate-400 border border-slate-200 rounded-xl outline-none text-sm font-mono focus:border-orange-500"
              />
              <button 
                type="button"
                onClick={() => {
                  if(newShopName && newShopUrl) {
                    const newShop = { id: `custom_${Date.now()}`, name: newShopName, urlPattern: newShopUrl };
                    setCustomShops([...customShops, newShop]);
                    setNewShopName(''); setNewShopUrl('');
                  }
                }}
                className="w-full sm:w-auto bg-slate-800 text-white font-bold px-4 py-3 rounded-xl hover:bg-slate-700 transition"
              >
                Hinzufügen
              </button>
            </div>

            {/* Liste der eigenen Shops */}
            {customShops.length > 0 && (
              <div className="mt-4 space-y-2">
                {customShops.map(shop => (
                  <div key={shop.id} className="flex justify-between items-center bg-slate-50 border border-slate-200 p-3 rounded-xl">
                    <div>
                      <p className="font-bold text-sm text-slate-800">{shop.name}</p>
                      <p className="text-[10px] text-slate-500 font-mono truncate max-w-[200px] sm:max-w-xs">{shop.urlPattern}</p>
                    </div>
                    <button 
                      type="button"
                      onClick={() => setCustomShops(customShops.filter(s => s.id !== shop.id))}
                      className="text-red-500 hover:bg-red-50 p-2 rounded-lg transition"
                    >
                      🗑️
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* KATEGORIEN MANAGER */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <div className="mb-6">
            <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-1">Kategorien & Tag-Bibliotheken</h2>
            <p className="text-xs text-slate-500">Definiere Haupt-Kategorien und die dazugehörigen, vorauswählbaren Tags.</p>
          </div>

          {/* BESTEHENDE KATEGORIEN */}
          <div className="space-y-4 mb-8">
            {categories.map((cat) => (
              <div key={cat.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-4 bg-slate-50 border border-slate-200 rounded-xl gap-4 hover:border-orange-300 transition">
                
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-white rounded-lg border border-slate-200 flex items-center justify-center text-2xl shadow-sm shrink-0 mt-1">
                    {cat.icon}
                  </div>
                  <div>
                    <p className="font-bold text-slate-800">{cat.name}</p>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                      {cat.tags && cat.tags.length > 0 ? cat.tags.join(', ') : 'Keine spezifischen Tags hinterlegt'}
                    </p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${cat.lendable ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                        {cat.lendable ? '✅ Verleihbar' : '❌ Verleih gesperrt'}
                      </span>
                      {cat.autoOpenWarranty && (
                        <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-700">
                          🧾 Garantie Auto-Offen
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 w-full sm:w-auto justify-end mt-2 sm:mt-0 pt-2 sm:pt-0 border-t sm:border-0 border-slate-200">
                  <button onClick={() => editCategory(cat)} className="bg-white text-slate-600 hover:text-orange-600 text-xs font-bold px-4 py-2 rounded-lg border border-slate-200 shadow-sm transition">✏️ Bearbeiten</button>
                  <button onClick={() => deleteCategory(cat.id)} className="bg-white text-slate-400 hover:text-red-500 text-xs font-bold px-3 py-2 rounded-lg border border-slate-200 shadow-sm transition">🗑️</button>
                </div>
              </div>
            ))}
          </div>

          {/* KATEGORIE ANLEGEN / BEARBEITEN */}
          <div className={`border-t border-slate-200 pt-6 -mx-6 px-6 -mb-6 pb-6 rounded-b-2xl transition-colors ${editingId ? 'bg-orange-50 border-orange-200' : 'bg-slate-50'}`}>
            <h3 className={`text-sm font-black mb-4 flex items-center gap-2 ${editingId ? 'text-orange-800' : 'text-slate-800'}`}>
              {editingId ? '✏️ Kategorie bearbeiten' : '✨ Neue Kategorie anlegen'}
            </h3>
            
            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-4">
                
                <div className="w-full sm:w-24 shrink-0 relative">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Icon</label>
                  <button 
                    type="button"
                    onClick={() => setShowIconPicker(!showIconPicker)} 
                    className="w-full h-12 bg-white border border-slate-300 rounded-xl outline-none text-center text-xl shadow-sm hover:border-orange-500 transition flex items-center justify-center"
                  >
                    {newIcon} <span className="text-[10px] ml-1 text-slate-400">▼</span>
                  </button>
                  
                  {showIconPicker && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setShowIconPicker(false)}></div>
                      <div className="absolute top-full left-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 flex flex-wrap gap-2 z-20">
                        {WORKSHOP_ICONS.map(icon => (
                          <button key={icon} type="button" onClick={() => { setNewIcon(icon); setShowIconPicker(false); }} className="w-8 h-8 flex items-center justify-center hover:bg-orange-100 rounded text-xl transition">
                            {icon}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                
                <div className="flex-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Haupt-Kategorie (z.B. Handwerkzeug)</label>
                  <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full p-3 bg-white border border-slate-300 rounded-xl outline-none font-bold text-slate-800 shadow-sm" required />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tag-Bibliothek (Kommagetrennt)</label>
                <textarea 
                  value={newTags} 
                  onChange={(e) => setNewTags(e.target.value)} 
                  placeholder="z.B. Hammer, Zange, Stechbeitel, Schraubendreher..." 
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl outline-none text-sm text-slate-700 shadow-sm h-24 resize-none" 
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Zusätzliche Eingabefelder (Kommagetrennt)</label>
                <input type="text" value={newAttributes} onChange={(e) => setNewAttributes(e.target.value)} placeholder="z.B. Länge (mm), Durchmesser..." className="w-full p-3 bg-white border border-slate-300 rounded-xl outline-none text-sm text-slate-700 shadow-sm" />
              </div>

              <div className="flex flex-col sm:flex-row gap-4 p-4 bg-white rounded-xl border border-slate-300 shadow-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newLendable} onChange={(e) => setNewLendable(e.target.checked)} className="w-4 h-4 text-orange-600 rounded" />
                  <span className="text-xs font-bold text-slate-700">Darf verliehen werden</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newAutoWarranty} onChange={(e) => setNewAutoWarranty(e.target.checked)} className="w-4 h-4 text-orange-600 rounded" />
                  <span className="text-xs font-bold text-slate-700">Garantie-Tresor standardmäßig aufklappen</span>
                </label>
              </div>

              <div className="flex flex-col gap-3 pt-2">
                <div className="flex gap-2">
                  <button type="submit" disabled={isSaving} className={`flex-1 text-white font-bold py-3.5 rounded-xl transition shadow-md ${editingId ? 'bg-slate-800 hover:bg-slate-700' : 'bg-orange-600 hover:bg-orange-700 shadow-orange-200'}`}>
                    {editingId ? 'Änderungen speichern' : '+ Neue Kategorie anlegen'}
                  </button>
                  {editingId && (
                    <button type="button" onClick={resetForm} className="px-6 bg-white border border-slate-300 text-slate-700 font-bold py-3.5 rounded-xl hover:bg-slate-50 transition shadow-sm">
                      Abbrechen
                    </button>
                  )}
                </div>
                
                {!editingId && (
                  <div className="text-center mt-2">
                    <button 
                      type="button" 
                      onClick={restoreDefaults} 
                      className="text-[10px] text-slate-400 hover:text-orange-600 transition underline decoration-dotted"
                    >
                      ⚠️ Standard-Bibliothek wiederherstellen (Überschreibt Datenbank)
                    </button>
                  </div>
                )}
              </div>

            </form>
          </div>

        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-white/80 backdrop-blur-md border-t border-slate-200 z-50 shadow-[0_-10px_40px_rgba(0,0,0,0.05)] pb-safe">
        <div className="max-w-3xl mx-auto flex justify-end">
          <button 
            onClick={() => saveSettings()} 
            disabled={isSaving} 
            className="w-full sm:w-auto bg-orange-600 text-white font-bold px-8 py-3 rounded-xl hover:bg-orange-700 transition shadow-lg text-lg flex items-center justify-center gap-2 active:scale-95"
          >
            {isSaving ? (
              <span className="animate-pulse">⏳ Speichert...</span>
            ) : (
              <>💾 Einstellungen speichern</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}