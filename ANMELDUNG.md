# Google-Anmeldung einschalten

Ohne diese Schritte bleibt alles beim Alten: Der Werkstattname allein öffnet die
Werkstatt. **Die Reihenfolge ist wichtig.** Die Zugriffsregeln (Schritt 6) kommen
zuletzt, sonst sperrst Du Dich aus.

## 1. Firebase: Anmeldung einschalten

[Firebase-Konsole](https://console.firebase.google.com/project/werkstatt-hub/authentication) → *Authentication*:

1. *Sign-in method* → **Google** aktivieren. Andere Methoden nur für den Mail-Link, siehe unten.
2. *Settings → Authorized domains* → `shedsync.vercel.app` hinzufügen.

## 2. Firebase: Dienstschlüssel erstellen

*Projekteinstellungen → Dienstkonten → Neuen privaten Schlüssel generieren*. Es
wird eine JSON-Datei heruntergeladen. Sie öffnet die ganze Datenbank: nicht ins
GitHub-Projekt legen, niemandem schicken und nach Schritt 3 löschen.

## 3. Vercel: Variablen eintragen

*Settings → Environment Variables*, nur für **Production**:

| Variable | Wert |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | ganzer Inhalt der JSON-Datei |
| `SHEDSYNC_OWNERS` | Besitzer der bestehenden Werkstätten, z.B. `meine-werkstatt=ich@gmail.com`, mehrere mit Komma |
| `NEXT_PUBLIC_LOGIN` | `google`, aber erst nach Schritt 4 |

`SHEDSYNC_OWNERS` verhindert, dass jemand anderes eine bestehende Werkstatt
übernimmt. Jede Änderung hier wirkt erst nach einem neuen Deploy.

## 4. Android-App neu bauen

1. Firebase-Konsole → *Projekteinstellungen → Meine Apps → App hinzufügen → Android*,
   Paketname `app.shedsync`.
2. SHA-1 eintragen. Im Ordner `android/`: `./gradlew signingReport` (Windows:
   `gradlew signingReport`), den Wert bei *Variant: debug* nehmen. Wird die App auf
   einem anderen PC gebaut, auch dessen SHA-1 eintragen.
3. **Danach** `google-services.json` herunterladen und nach `android/app/` legen.
   Baue die App nicht ohne diese Datei.
4. `npm install`, `npx cap sync`, in Android Studio ▶ **Run**, auf jedem Handy.
5. Damit die Handykamera QR-Codes direkt in der App öffnet: siehe Abschnitt 6 in
   [CAPACITOR.md](CAPACITOR.md).

## 5. Anmeldung einschalten und testen

1. `NEXT_PUBLIC_LOGIN` = `google` eintragen und neu deployen.
2. Anmelden und unter *Neue Werkstatt gründen* den Namen der **bestehenden**
   Werkstatt eingeben. Alle Daten sind da, Du bist Besitzer.
3. *Einstellungen → Mitglieder*: die anderen mit ihrer Google-Adresse einladen.
4. Auf allen Geräten anmelden und Claude eine Frage zum Inventar stellen.

Klappt etwas nicht: `NEXT_PUBLIC_LOGIN` löschen und neu deployen, dann ist alles
wie vorher.

## 6. Zugriffsregeln scharf stellen

Erst jetzt ist das Inventar geschützt.

1. Bisherige Regeln kopieren und aufbewahren.
2. *Firestore Database → Regeln*: Inhalt von `firestore.rules` einfügen, veröffentlichen.
3. *Storage → Regeln*: Inhalt von `storage.rules` einfügen, veröffentlichen. Fragt
   die Konsole, ob Storage auf Firestore zugreifen darf: zustimmen.
4. Nochmals prüfen: App öffnen, Foto hochladen, Claude fragen.
5. Unter *Einstellungen* Mitglieder und Schlüssel durchsehen. Bis hierhin konnte
   jeder etwas eintragen. Lösche, was Du nicht kennst.
6. Eigenen KI-Schlüssel erstellen, in Claude eintragen und den bisherigen
   gemeinsamen Schlüssel löschen.

Schon vorhandene Fotos bleiben über ihren langen, geheimen Link abrufbar.

## Zusätzlich: Anmelden per Mail-Link

Für Leute ohne Google-Konto. Zuerst die Google-Anmeldung fertig einrichten, dann:

1. Firebase-Konsole → *Authentication → Sign-in method* → **E-Mail/Passwort**
   aktivieren und darin **E-Mail-Link (Anmeldung ohne Passwort)** einschalten.
2. In Vercel `NEXT_PUBLIC_LOGIN` auf `google,mail` ändern und neu deployen.

Firebase begrenzt, wie viele solche Mails pro Tag rausgehen, im Gratis-Tarif sehr
knapp. Auf dem gleichen Gerät bleibt man angemeldet, der Link ist also selten nötig.
In der Android-App wird der Link aus der Mail kopiert und eingefügt.

## Andere KI

Jedes Mitglied verbindet unter *Einstellungen → Deine KI verbinden* seine eigene KI:

- **Mit Anmeldung (OAuth)**, z.B. ChatGPT und Claude: Adresse in der KI eintragen,
  anmelden, zustimmen. Das geht erst, wenn Schritt 3 und 5 erledigt sind.
- **Mit Schlüssel**: für Programme, die einen API-Schlüssel (Bearer) annehmen.

Beides steht danach in der Liste und lässt sich dort löschen. Wer als Mitglied
entfernt wird, dessen KI verliert den Zugriff sofort.

Waren die Regeln aus Schritt 6 schon veröffentlicht, als OAuth dazukam:
`firestore.rules` nochmals einfügen, sonst kann der Server die Verbindung nicht
speichern.
