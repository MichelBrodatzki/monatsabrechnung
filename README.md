# Monatsabrechnung

Diese selbst hostbare SvelteKit-App verteilt das monatliche Haushaltseinkommen nach Priorität auf gemeinsame und persönliche Ziele.

100 % Vibeprodukt. Ich habe es gebraucht, hatte aber keine Zeit, es selbst zu machen.

## Funktionen

- Du kannst Personen, Einkommen und zweckgebundene Zuschüsse erfassen.
- Du ordnest Ziele in Stufen. Die App füllt jede Stufe, bevor sie die nächste berücksichtigt.
- Bei knappem Einkommen verteilt die App das Geld innerhalb einer Stufe anteilig oder in gleichen Beträgen.
- Ziele können Beträge aus Actual Budget verwenden. Eine optionale Reststufe verteilt überschüssiges Geld.
- Die App zeigt Überweisungen an und bietet ein Monatsarchiv und eine Druckansicht.

## Start mit Docker Compose

Kopiere `.env.example` nach `.env` und setze mindestens `APP_USERNAME` und `APP_PASSWORD` für den Zugriffsschutz. Alternativ kannst du OIDC konfigurieren. Die verfügbaren Einstellungen stehen in `.env.example`.

```bash
cp .env.example .env
docker compose up -d --build
```

Die App ist unter `http://localhost:3000` erreichbar. Docker Compose speichert die Datenbank im lokalen Ordner `data/`. Nutze für den Zugriff über ein Netzwerk HTTPS.

## Lokale Entwicklung

Du brauchst Node.js 22 oder neuer.

```bash
npm ci
cp .env.example .env
npm run dev
```

Die App läuft standardmäßig unter `http://localhost:5173`.

## Produktion ohne Docker

```bash
npm ci
npm run build
DATABASE_PATH=./data/monatsabrechnung.db \
APP_USERNAME=mein-benutzer \
APP_PASSWORD=ein-langes-passwort \
npm start
```

Der Server lauscht standardmäßig auf Port 3000. Für Actual Budget muss das Verzeichnis `actual/` neben `build/` und `node_modules/` liegen. Starte die App aus dem Projektverzeichnis.

## Actual Budget

1. Setze `ACTUAL_SERVER_URL` in der `.env` auf die Adresse deines Actual-Servers und starte die App neu. Der Server muss für die App erreichbar sein.
2. Erstelle für jedes Budget einen [API-Schlüssel](https://actualbudget.org/docs/api/#api-keys) und kopiere seine Sync-ID aus den erweiterten Einstellungen.
3. Verbinde das Budget unter **Einstellungen** und **Actual Budget**. Gib bei verschlüsselten Budgets auch das Verschlüsselungspasswort ein.
4. Wähle beim Anlegen einer Stufe **Actual Budget** als Quelle und ordne die gewünschten Prioritäten und Empfänger zu.

Die App verwendet die monatliche Vorschau der [Budgetautomationen](https://actualbudget.org/docs/experimental/budget-automation/). Sie nimmt keine Budgetierungen in Actual vor. Alternativ kannst du mit `ACTUAL_BUDGETS_JSON` schreibgeschützte Verbindungen vorgeben. Ein Beispiel steht in `.env.example`.

Bewege den Mauszeiger über das Listensymbol unter der Stufennummer oder tippe darauf. Du siehst nach Budget und Kategoriegruppe geordnet, für welche Kategorien die Automationen dieser Stufe im gewählten Monat Geld vorsehen. Beim Abschließen speichert die App die Liste zusammen mit den Zielbeträgen.

Mit **Alle übrigen Prioritäten verfolgen** übernimmt ein Ziel alle Prioritäten, die du in diesem Budget keinem anderen Ziel zugeordnet hast. Das geht pro Budget und Monat für ein Ziel. Sind P0 bis P2 schon vergeben, übernimmt das Ziel beispielsweise P3 bis P5. Kommt P6 hinzu, berücksichtigt die App sie beim nächsten Aktualisieren oder spätestens beim Abschließen des Monats. Danach bleiben die Prioritäten und Beträge für diesen Monat festgeschrieben.

## OIDC-Anmeldung

Trage die OIDC-Einstellungen in `.env` ein:

```dotenv
OIDC_ISSUER=https://login.example.org/application/o/monatsabrechnung/
OIDC_CLIENT_ID=monatsabrechnung
OIDC_CLIENT_SECRET=ein-langes-client-secret
OIDC_REDIRECT_URI=https://abrechnung.example.org/auth/callback
OIDC_GROUPS_CLAIM=groups
OIDC_ALLOWED_GROUPS=familie,finanzen
OIDC_SCOPES=openid profile email
OIDC_CLIENT_AUTH_METHOD=client_secret_basic
OIDC_SESSION_TTL_SECONDS=43200
```

Registriere `OIDC_REDIRECT_URI` beim Anbieter als Callback-URL. Trenne die erlaubten Gruppen in `OIDC_ALLOWED_GROUPS` durch Kommas. OIDC hat Vorrang vor `APP_USERNAME` und `APP_PASSWORD`.

## Sicherung

Exportiere unter **Einstellungen** und **Datensicherung** eine JSON-Datei oder kopiere bei gestopptem Server die SQLite-Datei aus `data/`. Sichere vor einem JSON-Import die SQLite-Datei.

JSON-Sicherungen enthalten keine Actual-Zugangsdaten. Für manuell gespeicherte Actual-Verbindungen sichere die Datei `<DATABASE_PATH>.actual-key` getrennt und geschützt. Die App benötigt sie, um die Zugangsdaten nach einem Umzug mit der SQLite-Datei zu entschlüsseln.

## Prüfungen

```bash
npm run check
npm test
npm run build
```
