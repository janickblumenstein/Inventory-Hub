"use client";

import { useEffect, useId, useRef, useState } from 'react';
import { requestCameraPermission } from '../lib/brotherPrint';

// Startet die Rückkamera sofort und meldet jeden erkannten QR-/Strichcode einmal.
export default function CodeScanner({ onScan }: { onScan: (text: string) => void }) {
  const elementId = 'scanner-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const onScanRef = useRef(onScan);
  useEffect(() => { onScanRef.current = onScan; });
  const [state, setState] = useState<'starting' | 'running' | 'error'>('starting');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let scanner: any = null;
    let started: Promise<unknown> = Promise.resolve();
    let lastText = '';

    (async () => {
      await requestCameraPermission();
      const { Html5Qrcode } = await import('html5-qrcode');
      if (cancelled) return;
      scanner = new Html5Qrcode(elementId);
      started = scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (w: number, h: number) => ({ width: Math.floor(w * 0.85), height: Math.floor(Math.min(h * 0.7, w * 0.6)) }),
        },
        (text: string) => {
          if (cancelled || text === lastText) return;
          lastText = text;
          onScanRef.current(text);
        },
        () => {}
      );
      await started;
      if (!cancelled) setState('running');
    })().catch((e) => {
      console.warn('Kamera konnte nicht gestartet werden:', e);
      if (!cancelled) setState('error');
    });

    return () => {
      cancelled = true;
      // Erst stoppen, wenn der Start durch ist, sonst bleibt die Kamera an.
      started.then(() => scanner?.stop()).then(() => scanner?.clear()).catch(() => {});
    };
  }, [elementId, attempt]);

  return (
    <div className="relative w-full min-h-[200px] bg-black">
      <div id={elementId} className="w-full" />
      {state === 'starting' && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">Kamera startet…</p>
      )}
      {state === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-slate-200">Kein Zugriff auf die Kamera. Erlaube ihn in den Einstellungen des Handys und versuch es nochmals.</p>
          <button
            type="button"
            onClick={() => { setState('starting'); setAttempt(attempt + 1); }}
            className="bg-orange-600 text-white font-bold text-sm px-4 py-2 rounded-lg"
          >
            Nochmals versuchen
          </button>
        </div>
      )}
    </div>
  );
}
