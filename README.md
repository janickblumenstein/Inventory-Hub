This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Bilderkennung einrichten (optional)

In Vercel unter *Settings → Environment Variables* eintragen und neu deployen:

| Variable | Wert |
|---|---|
| `GEMINI_API_KEY` | Schlüssel aus Google AI Studio |
| `AI_ACCESS_CODE` | frei gewählter Code, der danach in der App unter *Einstellungen → Bilderkennung* eingetragen wird |
| `GEMINI_MODEL` | optional, Standard `gemini-3.8-flash` |

## Eigene KI verbinden

`/api/claude` ist ein MCP-Server, über den Claude, ChatGPT und andere KI-Programme
das Inventar lesen und ergänzen können. Eingerichtet wird er in der App unter
*Einstellungen → Deine KI verbinden*; in der Datenbank liegt nur der Hash des
Schlüssels. Die Werkzeuge stehen in `lib/connector/server.ts`, die Anmeldung für
Programme ohne Schlüssel (OAuth, nur mit Google-Anmeldung) in `lib/connector/oauth.ts`.

## Einkaufsliste mit Gedächtnis

Jedes Abhaken hält den Kauftag fest (`settings/shopping`). Daraus und aus der
Einschätzung der KI entsteht pro Produkt ein Rhythmus, und im Tab *Einkauf*
erscheint, was wohl wieder nötig ist. Von Hand gesetzte Rhythmen haben Vorrang.
Die Regeln dafür stehen in `lib/shopping.ts`.

## Anmeldung mit Google

Mit `NEXT_PUBLIC_LOGIN=google` verlangt die App ein Google-Konto, und jede
Werkstatt ist nur für ihre Mitglieder offen. Einrichtung Schritt für Schritt in
[ANMELDUNG.md](ANMELDUNG.md). Getestet wird das in `tests/`.

## Lokal gegen Testdaten entwickeln

Mit laufenden Firebase-Emulatoren (Firestore auf 8080, Storage auf 9199, Auth auf 9099):

```bash
NEXT_PUBLIC_FIREBASE_EMULATOR=1 npm run dev
```
