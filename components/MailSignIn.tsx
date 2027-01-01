"use client";

import { useEffect, useRef, useState } from 'react';
import { finishMailSignIn, isMailLink, mailWaiting, sendMailLink, signInProblem } from '../lib/auth';

const INPUT = 'w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 outline-none focus:border-orange-500';
const BUTTON = 'mt-3 w-full bg-slate-800 text-white font-bold py-3 rounded-xl disabled:opacity-50';

// Anmeldung ohne Google-Konto: Der Link kommt per Mail
export default function MailSignIn() {
  const [mail, setMail] = useState('');
  const [step, setStep] = useState<'ask' | 'sent' | 'confirm'>('ask');
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const started = useRef(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try { await action(); } catch (e) { setProblem(signInProblem(e)); } finally { setBusy(false); }
  };

  // Aus der Mail zurück: Auf dem gleichen Gerät geht es von selbst weiter, sonst fragt Firebase nach der Adresse.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!isMailLink(window.location.href)) return;
    const known = mailWaiting();
    setStep('confirm');
    setMail(known);
    if (known) finishMailSignIn(known, window.location.href).catch((e) => { setProblem(signInProblem(e)); setStep('ask'); });
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const address = mail.trim().toLowerCase();
    if (step === 'ask') run(async () => { await sendMailLink(address); setStep('sent'); });
    if (step === 'confirm') run(() => finishMailSignIn(address, window.location.href));
    if (step === 'sent') run(() => finishMailSignIn(address, pasted.trim()));
  };

  return (
    <form onSubmit={submit} className="mt-8 pt-6 border-t border-slate-200 text-left">
      {step === 'sent' ? (
        <>
          <p role="status" className="text-sm text-slate-700">Wir haben einen Link an <strong className="break-all">{mail}</strong> geschickt. Tippe ihn in der Mail an. Kommt nichts, schau im Spam-Ordner nach.</p>
          <label className="block mt-4">
            <span className="block text-sm text-slate-700 mb-2">In der Android-App: Den Link in der Mail nicht öffnen, sondern kopieren und hier einfügen.</span>
            <input type="text" required aria-label="Link aus der Mail" placeholder="Link aus der Mail" autoComplete="off" value={pasted} onChange={(e) => setPasted(e.target.value)} className={INPUT} />
          </label>
          <button type="submit" disabled={busy} className={BUTTON}>{busy ? 'Einen Moment…' : 'Anmelden'}</button>
          <button type="button" onClick={() => { setStep('ask'); setProblem(''); }} className="mt-3 text-sm text-slate-600 underline">Andere Adresse</button>
        </>
      ) : (
        <>
          <label className="block">
            <span className="block text-sm font-bold text-slate-700 mb-2">{step === 'confirm' ? 'An welche Adresse ging der Link?' : 'Ohne Google: Link per Mail'}</span>
            <input type="email" required aria-label="Mailadresse" placeholder="name@beispiel.ch" autoComplete="email" value={mail} onChange={(e) => setMail(e.target.value)} className={INPUT} />
          </label>
          <button type="submit" disabled={busy} className={BUTTON}>{busy ? 'Einen Moment…' : step === 'confirm' ? 'Anmelden' : 'Link schicken'}</button>
        </>
      )}
      {problem && <p role="alert" className="mt-4 text-sm font-medium text-red-700">{problem}</p>}
    </form>
  );
}
