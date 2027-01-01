// Schalter für die Anmeldung: "google" oder "google,mail" (zusätzlich Link per Mail).
// Ohne ihn öffnet wie bisher der Werkstattname allein.
const METHODS = (process.env.NEXT_PUBLIC_LOGIN || '').split(',').map((m) => m.trim());
export const LOGIN_REQUIRED = METHODS.includes('google');
export const MAIL_LOGIN = LOGIN_REQUIRED && METHODS.includes('mail');
