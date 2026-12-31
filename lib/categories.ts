// Kategorien samt Standard-Bibliothek (gilt, solange nichts Eigenes gespeichert ist).
export type CategoryConfig = {
  id: string;
  icon: string;
  name: string; 
  lendable: boolean;
  autoOpenWarranty: boolean;
  attributes: string[]; 
  tags: string[]; 
};

// Deine detaillierte Bibliothek
export const DEFAULT_CATEGORIES: CategoryConfig[] = [
  { id: 'saegen-trennen', icon: '🪚', name: 'Sägen & Trennen', lendable: true, autoOpenWarranty: true, attributes: ['Leistung'], tags: ["Kappsäge", "Stichsäge", "Handkreissäge", "Tischkreissäge", "Winkelschleifer (Flex)", "Handsäge", "Japan-Säge", "Multitool", "Sägeblatt", "Trennscheibe"] },
  { id: 'handwerkzeug', icon: '🔨', name: 'Handwerkzeug', lendable: true, autoOpenWarranty: false, attributes: [], tags: ["Hammer", "Schraubendreher", "Zange", "Stechbeitel", "Hobel", "Feile", "Wasserwaage", "Maßband", "Schraubenschlüssel", "Inbus", "Schraubzwinge"] },
  { id: 'maschinen', icon: '🔌', name: 'Maschinen (Bohren/Schleifen)', lendable: true, autoOpenWarranty: true, attributes: ['Leistung', 'Energiequelle'], tags: ["Akkuschrauber", "Bohrmaschine", "Bohrhammer", "Oberfräse", "Exzenterschleifer", "Schwingschleifer", "Kompressor", "Staubsauger"] },
  { id: 'befestigung', icon: '🔩', name: 'Befestigung', lendable: false, autoOpenWarranty: false, attributes: ['Länge (mm)', 'Durchmesser', 'Antrieb', 'Kopfform'], tags: ["Holzschraube", "Metallschraube", "Dübel", "Nagel", "Mutter", "Unterlegscheibe", "Gewindestange", "Winkel", "Scharnier"] },
  { id: 'chemie-verbrauch', icon: '🧪', name: 'Chemie & Verbrauch', lendable: false, autoOpenWarranty: false, attributes: [], tags: ["Schmierspray", "PTFE", "WD-40", "Holzleim", "Montagekleber", "Silikon", "Acryl", "Lack", "Farbe", "Pinsel", "Schleifpapier", "Klebeband", "Öl"] },
  { id: 'gartengeraete', icon: '🌱', name: 'Gartengeräte', lendable: true, autoOpenWarranty: false, attributes: [], tags: ["Rasenmäher", "Heckenschere", "Kettensäge", "Freischneider", "Schaufel", "Spaten", "Rechen", "Besen", "Gartenschere", "Gartenschlauch", "Gießkanne"] },
  { id: 'zubehoer-sonstiges', icon: '📦', name: 'Zubehör & Sonstiges', lendable: true, autoOpenWarranty: false, attributes: [], tags: ["Aufbewahrung", "Ersatzteil", "Akku", "Ladegerät", "Schutzausrüstung", "Kabeltrommel", "Beleuchtung"] }
];

// Felder mit diesen Namen bekommen im Formular ein Dropdown. Eigene Werte bleiben über „Andere …“ möglich.
const ATTRIBUTE_OPTIONS: Record<string, string[]> = {
  antrieb: ['Torx T10', 'Torx T15', 'Torx T20', 'Torx T25', 'Torx T30', 'Torx T40', 'Kreuz PH1', 'Kreuz PH2', 'Kreuz PH3', 'Kreuz PZ1', 'Kreuz PZ2', 'Kreuz PZ3', 'Schlitz', 'Innensechskant (Inbus)', 'Aussensechskant'],
  kopfform: ['Senkkopf', 'Linsensenkkopf', 'Linsenkopf', 'Tellerkopf', 'Zylinderkopf', 'Flachkopf', 'Sechskantkopf', 'Ohne Kopf'],
};

export function attributeOptions(name: string): string[] | undefined {
  return ATTRIBUTE_OPTIONS[name.trim().toLowerCase()];
}

export function resolveCategories(stored: unknown): CategoryConfig[] {
  if (!Array.isArray(stored) || stored.length === 0) return DEFAULT_CATEGORIES;
  return stored.map((c) => ({ ...c, attributes: c.attributes || [], tags: c.tags || [] }));
}
