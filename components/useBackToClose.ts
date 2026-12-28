"use client";

import { useEffect, useRef } from 'react';

export const BACK_EVENT = 'shedsync:back';

// Android-Zurück schliesst zuerst ein offenes Fenster, bevor es die Seite verlässt.
export function useBackToClose(isOpen: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: Event) => { e.preventDefault(); closeRef.current(); };
    window.addEventListener(BACK_EVENT, handler);
    return () => window.removeEventListener(BACK_EVENT, handler);
  }, [isOpen]);
}
