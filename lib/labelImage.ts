// Rendert Etiketten als PNG (Base64, ohne data:-Prefix) für den Brother-Druck.
//
// Wichtig für den PT-P710BT (Thermodruck, 180 dpi):
// - Auf 24-mm-Tape sind exakt 128 Druckpunkte Höhe verfügbar. Wir rendern
//   GENAU in dieser Auflösung, damit das SDK nicht skaliert (keine Unschärfe).
// - Das SDK zieht das Bild auf die GANZE Bandbreite (24 mm = 170 Punkte), nicht
//   auf den druckbaren Teil. Das fertige Bild bekommt darum rundum einen weissen
//   Rand (addTapeMargins). Ohne ihn wird alles 1,33-mal zu gross und an den
//   Enden abgeschnitten (am Ausdruck nachgemessen).
// - Die Etikettenlänge passt sich dem Inhalt an (so kurz wie möglich);
//   die konfigurierte Länge (Settings) wirkt als Obergrenze, samt Rand.
// - QR mit Ruhezone (weißer Rand) und ganzzahligen Modul-Pixeln -> scannbar.
// - Am Ende ein harter Schwarz/Weiß-Threshold: Thermodrucker können kein Grau.
import QRCode from 'qrcode';
import { labelText, labelDiameter, svgDataUrl, type LabelItem } from './labelText';

export type { LabelItem };

export type LabelLocation = {
  id: string;
  name?: string;
  code?: string;
};

export type LabelLoan = {
  borrowerName?: string;
  quantity?: number;
  borrowDate?: string | null;
  expectedReturnDate?: string | null;
};

const DPI = 180;
const ICON_PX = 112;
const END_MARGIN_MM = 2.5;         // so viel bleibt an beiden Enden unbedruckt
const MAX_DOT_LABEL_MM = 50;       // Etiketten für kleine Schubladen
const LABEL_HEIGHT = 128;          // druckbare Höhe auf 24-mm-Tape
export const DEFAULT_LABEL_LENGTH_MM = 60;

// Bandbreite in mm und druckbare Punkte. Auf schmalem Band verkleinert der
// Drucker das Bild; für echte Millimeter muss man das herausrechnen.
const TAPES: Record<string, { mm: number; dots: number }> = {
  W3_5: { mm: 3.5, dots: 24 }, W6: { mm: 6, dots: 32 }, W9: { mm: 9, dots: 50 },
  W12: { mm: 12, dots: 70 }, W18: { mm: 18, dots: 112 }, W24: { mm: 24, dots: 128 },
};
const findTape = (name: string) => TAPES[name.trim().toUpperCase()];

// Bildpixel je gedrucktem Millimeter
const pxPerMm = (tape: string) => (DPI / 25.4) * (LABEL_HEIGHT / (findTape(tape) ?? TAPES.W24).dots);

// Punkt in Originalgrösse: Durchmesser in Bildpixeln, 0 = passt nicht aufs Band
// oder Bandbreite unbekannt (lieber kein Punkt als ein falscher).
export function diameterDotPx(diameterMm: number | null, tape: string): number {
  if (!diameterMm || !findTape(tape)) return 0;
  const px = Math.round(diameterMm * pxPerMm(tape));
  return px <= LABEL_HEIGHT - 4 ? px : 0;
}

export function buildItemLabelUrl(origin: string, itemId: string): string {
  return `${origin}/item/${itemId}`;
}

export function buildLocationLabelUrl(origin: string, locationId: string): string {
  return `${origin}/locations/${locationId}`;
}

// Setzt das Etikett in die Mitte des ganzen Bands, siehe Kopfkommentar.
function addTapeMargins(source: HTMLCanvasElement, tape: string): string {
  const side = Math.round(END_MARGIN_MM * pxPerMm(tape));
  const canvas = document.createElement('canvas');
  canvas.width = source.width + 2 * side;
  canvas.height = Math.round((findTape(tape) ?? TAPES.W24).mm * pxPerMm(tape));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D-Kontext nicht verfügbar');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, side, Math.round((canvas.height - source.height) / 2));
  return canvas.toDataURL('image/png').split(',')[1];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// QR mit ganzzahligem Modul-Maßstab rendern (scharfe Kanten) und so groß wie
// möglich innerhalb von maxSize. margin:2 Module Ruhezone ist einkalkuliert.
// small: Modul aus 2 statt 3 Punkten und weniger Fehlerkorrektur, rund 8 mm gross.
async function renderQr(url: string, maxSize: number, small = false): Promise<HTMLImageElement> {
  for (const scale of small ? [2] : [5, 4, 3, 2]) {
    const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: small ? 'L' : 'M', margin: 2, scale });
    const img = await loadImage(dataUrl);
    if (img.height <= maxSize) return img;
  }
  const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: maxSize });
  return loadImage(dataUrl);
}

type Line = { text: string; kind: 'title' | 'mono' | 'small' };
type FittedLine = { text: string; font: string; h: number };

// Text einpassen: Font verkleinern bis er passt, sonst mit „…" kürzen.
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startPx: number, minPx: number, weight: string, family: string): { text: string; font: string } {
  let size = startPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return { text, font: ctx.font };
    size -= 2;
  }
  ctx.font = `${weight} ${minPx}px ${family}`;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
  return { text: t + (t !== text ? '…' : ''), font: ctx.font };
}

// Titel einpassen: erst schrumpfend in einer Zeile versuchen, dann auf
// zwei Zeilen umbrechen (Wortgrenzen) statt abzuschneiden.
function fitTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: 1 | 2): FittedLine[] {
  const family = 'Arial, sans-serif';
  for (let size = 44; size >= 20; size -= 2) {
    ctx.font = `bold ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return [{ text, font: ctx.font, h: size + 6 }];
  }
  if (maxLines === 2) {
    const size = 24;
    ctx.font = `bold ${size}px ${family}`;
    const words = text.split(/\s+/);
    let line1 = '';
    let i = 0;
    while (i < words.length) {
      const test = line1 ? `${line1} ${words[i]}` : words[i];
      if (ctx.measureText(test).width <= maxWidth) { line1 = test; i++; }
      else break;
    }
    // Nur wenn ein sauberer Wortumbruch möglich ist, zweizeilig rendern.
    if (line1 && i > 0 && i < words.length) {
      const rest = words.slice(i).join(' ');
      let line2 = rest;
      while (line2.length > 1 && ctx.measureText(line2 + '…').width > maxWidth) line2 = line2.slice(0, -1);
      return [
        { text: line1, font: ctx.font, h: size + 5 },
        { text: line2 + (line2 !== rest ? '…' : ''), font: ctx.font, h: size + 5 },
      ];
    }
  }
  return [{ ...fitText(ctx, text, maxWidth, 20, 18, 'bold', family), h: 26 }];
}

function fitLines(ctx: CanvasRenderingContext2D, lines: Line[], maxTextWidth: number, maxTitleLines: 1 | 2): FittedLine[] {
  return lines
    .filter(l => l.text.trim() !== '')
    .flatMap(l => {
      if (l.kind === 'title') return fitTitle(ctx, l.text, maxTextWidth, maxTitleLines);
      if (l.kind === 'mono') return [{ ...fitText(ctx, l.text, maxTextWidth, 28, 14, 'bold', 'monospace'), h: 32 }];
      return [{ ...fitText(ctx, l.text, maxTextWidth, 18, 12, 'normal', 'Arial, sans-serif'), h: 22 }];
    });
}

// Bricht an Wortgrenzen um, zu lange Wörter mittendrin. ctx.font muss gesetzt sein.
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): { lines: string[]; broken: boolean } {
  const fits = (t: string) => ctx.measureText(t).width <= maxWidth;
  const lines: string[] = [];
  let line = '', broken = false;
  // Zahl und Einheit bleiben zusammen (geschütztes Leerzeichen)
  const glued = text.replace(/(\d) (?=(?:mm²?|cm|ml|l|V|A|W)(?![\p{L}\d]))/gu, '$1\u00a0');
  for (let word of glued.split(/ +/).filter(Boolean)) {
    if (line && fits(`${line} ${word}`)) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    while (!fits(word) && word.length > 1) {
      const cut = (k: number) => word.slice(0, k).replace(/-$/, '') + '-';
      let n = word.length - 1;
      while (n > 1 && !fits(cut(n))) n--;
      // Vorhandenen Bindestrich bevorzugen
      const hyphen = word.lastIndexOf('-', n - 1) + 1;
      if (hyphen > 1) n = hyphen;
      lines.push(cut(n));
      word = word.slice(n);
      broken = true;
    }
    line = word;
  }
  if (line) lines.push(line);
  return { lines, broken };
}

// Grösster Schriftgrad, bei dem der ganze Text in Breite und Höhe passt.
// Erst wenn auch der kleinste nicht reicht, wird gekürzt.
function fitBlock(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxHeight: number, startPx: number, minPx: number, weight: string): FittedLine[] {
  const setFont = (size: number) => { ctx.font = `${weight} ${size}px Arial, sans-serif`; };
  const lineHeight = (size: number) => Math.round(size * 1.15);
  const wholeWords = [true, false]; // lieber kleiner drucken als Wörter trennen
  for (const strict of wholeWords) {
    for (let size = startPx; size >= minPx; size -= 1) {
      setFont(size);
      const { lines, broken } = wrap(ctx, text, maxWidth);
      if (lines.length * lineHeight(size) <= maxHeight && !(strict && broken)) {
        return lines.map((t) => ({ text: t, font: ctx.font, h: lineHeight(size) }));
      }
    }
  }
  setFont(minPx);
  const room = Math.max(0, Math.floor(maxHeight / lineHeight(minPx)));
  const lines = wrap(ctx, text, maxWidth).lines.slice(0, room);
  if (room > 0) {
    let last = lines[room - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
    lines[room - 1] = last + '…';
  }
  return lines.map((t) => ({ text: t, font: ctx.font, h: lineHeight(minPx) }));
}

// Item-Etikett: nutzt die volle Bandhöhe, je nach Text vier bis fünf Zeilen.
function fitItemLines(ctx: CanvasRenderingContext2D, item: LabelItem, maxWidth: number, maxHeight: number): FittedLine[] {
  const { size, name, tags } = labelText(item);
  const height = (lines: FittedLine[]) => lines.reduce((s, l) => s + l.h, 0);
  const TAG_H = 18;
  const head = size ? fitBlock(ctx, size.replace(/ /g, '\u00a0'), maxWidth, 70, 60, 16, 'bold') : [];
  const body = name ? fitBlock(ctx, name, maxWidth, maxHeight - height(head) - (tags.length ? TAG_H : 0), 36, 16, 'bold') : [];
  // Tags nur ganz und nur, solange noch Platz ist
  const room = Math.min(2, Math.floor((maxHeight - height(head) - height(body)) / TAG_H));
  ctx.font = 'normal 16px Arial, sans-serif';
  let shown: string[] = [];
  for (const tag of tags) {
    const next = wrap(ctx, [...shown, tag].join(' · '), maxWidth);
    if (next.lines.length <= room && !next.broken) shown = [...shown, tag];
  }
  const foot = shown.length > 0 ? wrap(ctx, shown.join(' · '), maxWidth).lines.map((t) => ({ text: t, font: ctx.font, h: TAG_H })) : [];
  return [...head, ...body, ...foot];
}

// Alles unter dieser Helligkeit wird schwarz, der Rest weiß.
function applyThreshold(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < 150 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
}

type FitLines = (ctx: CanvasRenderingContext2D, maxWidth: number, maxHeight: number) => FittedLine[];

async function renderLabel(qrUrl: string, lines: Line[] | FitLines, maxLengthMm: number, maxTitleLines: 1 | 2 = 2, dotPx = 0, icon: HTMLImageElement | null = null, tape = 'W24'): Promise<string> {
  const height = LABEL_HEIGHT;
  const maxWidth = Math.max(Math.floor((Math.max(maxLengthMm, 30) - 2 * END_MARGIN_MM) * pxPerMm(tape)), height + 40);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D-Kontext nicht verfügbar');

  const qrImg = await renderQr(qrUrl, height - 4, dotPx > 0 && findTape(tape) === TAPES.W24); // auf schmalerem Band unlesbar
  const qrX = 2;
  const textX = qrX + qrImg.width + 8;
  const markPx = dotPx || (icon ? ICON_PX : 0);
  const markSpace = markPx ? markPx + 10 : 0;
  const textWidth = maxWidth - textX - 6 - markSpace;

  // Phase 1: Zeilen gegen die maximal verfügbare Breite einpassen und messen.
  let fitted = typeof lines === 'function'
    ? lines(ctx, textWidth, height - 4)
    : fitLines(ctx, lines, textWidth, maxTitleLines);
  // Passt es in der Höhe nicht (z.B. 2-zeiliger Titel + viele Infozeilen),
  // den Titel auf eine Zeile reduzieren.
  if (typeof lines !== 'function' && fitted.reduce((s, l) => s + l.h, 0) > height - 2 && maxTitleLines === 2) {
    fitted = fitLines(ctx, lines, textWidth, 1);
  }
  let actualTextWidth = 0;
  for (const line of fitted) {
    ctx.font = line.font;
    actualTextWidth = Math.max(actualTextWidth, ctx.measureText(line.text).width);
  }

  // Etikett nur so lang wie nötig (Inhalt), gedeckelt durch das Maximum.
  // Ohne Textzeilen (nur QR) wird es minimal: QR + Rand.
  const width = fitted.length === 0
    ? qrImg.width + 8
    : Math.min(maxWidth, Math.ceil(textX + actualTextWidth + 8 + markSpace));

  // Phase 2: Canvas final dimensionieren (setzt den Kontext zurück) und zeichnen.
  canvas.width = width;
  canvas.height = height;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(qrImg, qrX, Math.round((height - qrImg.height) / 2));

  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';
  const totalH = fitted.reduce((s, l) => s + l.h, 0);
  let y = Math.round((height - totalH) / 2);
  for (const line of fitted) {
    ctx.font = line.font;
    ctx.fillText(line.text, textX, y + line.h / 2);
    y += line.h;
  }
  if (dotPx && fitted.length > 0) {
    ctx.beginPath();
    ctx.arc(width - 4 - dotPx / 2, height / 2, dotPx / 2, 0, 2 * Math.PI);
    ctx.fill();
  } else if (icon && fitted.length > 0) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(icon, width - 4 - ICON_PX, (height - ICON_PX) / 2, ICON_PX, ICON_PX);
  }

  applyThreshold(ctx, width, height);
  return addTapeMargins(canvas, tape);
}

// 🏷️ Item-Etikett: QR -> /item/{id}, daneben Grösse, Name und Tags. Bewusst
// kompakt –
// ohne Lagerort-Code und ohne Eigentümer (steht alles in der App hinterm QR).
// Bei Schrauben, Dübeln usw. rechts ein Punkt im echten Durchmesser, sonst das Symbol.
// withText=false druckt nur den QR-Code (minimales Tape).
export async function renderLabelToPng(
  item: LabelItem,
  _ownerName: string,
  origin: string,
  maxLengthMm: number = DEFAULT_LABEL_LENGTH_MM,
  withText: boolean = true,
  tape: string = 'W24'
): Promise<string> {
  const dotPx = withText ? diameterDotPx(labelDiameter(item), tape) : 0;
  const svg = withText && !dotPx ? item.labelIcon?.svg : '';
  // Feste Grösse setzen, sonst rastert der Browser mit 1em und es wird unscharf
  const icon = svg
    ? await loadImage(svgDataUrl(svg.replace(/^<svg([^>]*)>/, (_, attrs: string) =>
        `<svg${attrs.replace(/\s(?:width|height)="[^"]*"/g, '')} width="${ICON_PX}" height="${ICON_PX}">`))).catch(() => null)
    : null;
  return renderLabel(
    buildItemLabelUrl(origin, item.id),
    withText ? (ctx, width, height) => fitItemLines(ctx, item, width, height) : [],
    dotPx ? Math.min(maxLengthMm, MAX_DOT_LABEL_MM) : maxLengthMm,
    2,
    dotPx,
    icon,
    tape
  );
}

// 📍 Lagerort-Etikett: QR -> /locations/{id}, daneben Name (+ Code, falls gesetzt).
export async function renderLocationLabelToPng(
  loc: LabelLocation,
  _ownerName: string,
  origin: string,
  maxLengthMm: number = DEFAULT_LABEL_LENGTH_MM,
  withText: boolean = true,
  tape: string = 'W24'
): Promise<string> {
  return renderLabel(
    buildLocationLabelUrl(origin, loc.id),
    withText
      ? [
          { text: (loc.name || 'Lagerort').toUpperCase(), kind: 'title' },
          { text: loc.code || '', kind: 'mono' },
        ]
      : [],
    maxLengthMm,
    2,
    0,
    null,
    tape
  );
}

// 🤝 Verleih-Etikett: hier gehören Eigentümer, Ausleiher und die Daten drauf –
// der Text ist der Zweck dieses Etiketts, daher immer mit Text. Der Titel
// bleibt einzeilig, damit die Infozeilen Platz haben.
export async function renderLoanLabelToPng(
  item: LabelItem,
  loan: LabelLoan,
  ownerName: string,
  origin: string,
  maxLengthMm: number = 90,
  tape: string = 'W24'
): Promise<string> {
  const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('de-CH') : '');
  const since = fmt(loan.borrowDate);
  const back = fmt(loan.expectedReturnDate);
  const dateLine = [since ? `Seit: ${since}` : '', back ? `Zurück: ${back}` : ''].filter(Boolean).join(' · ');
  return renderLabel(
    buildItemLabelUrl(origin, item.id),
    [
      { text: (item.name || 'Item').toUpperCase(), kind: 'title' },
      { text: `Eigentum: ${ownerName || 'ShedSync'}`, kind: 'small' },
      { text: `An: ${loan.borrowerName || '?'}${loan.quantity && loan.quantity > 1 ? ` (${loan.quantity}x)` : ''}`, kind: 'small' },
      { text: dateLine, kind: 'small' },
    ],
    maxLengthMm,
    1,
    0,
    null,
    tape
  );
}
