# Monatsabrechnung

Eine selbst hostbare SvelteKit-Webapp, die das monatliche Haushaltseinkommen nach Priorität auf gemeinsame und persönliche Ziele verteilt.

100% Vibeprodukt. Habe ich gebraucht, aber keine Zeit es selbst zu machen.

## Funktionen

- Personen werden zentral unter **Einstellungen** verwaltet.
- Mehrere frei benennbare Einkommensquellen pro Person und Sondereinnahmen für das Gemeinschaftskonto.
- Zweckgebundene Zuschüsse für persönliche Ziele, auch bei gemischten Actual-Prioritäten.
- Frei sortierbare Stufen mit einem oder mehreren Zielen und optionaler Reststufe.
- Mehrere Ziele aus einem oder verschiedenen Actual-Budgets pro Stufe.
- Bei knappem Einkommen je Stufe zwischen anteiliger Verteilung und gleichen Beträgen wählen.
- Centgenaue Verteilung mit Anzeige der gedeckten Beträge, offenen Ziele und Überweisungen.
- Monatsarchiv, Abschlussstatus und A4-Druckansicht.
- SQLite-Datenbank und JSON-Sicherung.
- Optionaler OIDC-Login mit Zugriff über Gruppen-Claims.
- Optionaler HTTP-Basisschutz über Umgebungsvariablen.

## Ziele nach Priorität

1. Unter **Einnahmen → Einkommensquelle hinzufügen** eine Person auswählen, die Quelle benennen (z. B. Gehalt oder Nebenjob) und den Betrag eintragen. Für jede weitere Quelle wiederholen. Zum Ändern oder Entfernen die jeweilige Zeile anklicken. Die Summe pro Person steht unter **Überweisungen**. **Sondereinnahme hinzufügen** erfasst Geld, das direkt auf dem Gemeinschaftskonto eingeht.
2. Unter **Ziele nach Priorität** eine Stufe anklicken oder hinzufügen. Jedes Ziel hat einen Gesamtbetrag und einen Empfänger. Möglich sind das Gemeinschaftskonto, eine einzelne Person oder eine gleichmäßige Aufteilung auf alle.
3. Über **+ Ziel hinzufügen** weitere Ziele in derselben Stufe anlegen. Unter **Bei zu wenig Einkommen** die Verteilung für diese Stufe wählen. Das gilt für manuelle Stufen und für Actual Budget.
4. Mit den Pfeilen die Reihenfolge festlegen. Beispielsweise kommen gemeinsame Fixkosten zuerst, dann persönliche Fixkosten, gemeinsame Wünsche, persönliche Wünsche und ETFs.
5. Optional bei einer manuellen Stufe mit nur einem Ziel **Als letzte Stufe den gesamten Restbetrag verwenden** aktivieren. Diese Stufe bleibt ganz unten. Ohne Reststufe bleibt überschüssiges Geld auf dem Gemeinschaftskonto und wird als noch nicht verteilt ausgewiesen.

Die App füllt jede Stufe vollständig, bevor sie die nächste beginnt. Bleiben für zwei Ziele von 100 € und 200 € nur 150 € übrig, erhalten alle folgenden Stufen 0 €. Wie die beiden Ziele die 150 € teilen, hängt von der Einstellung ab.

- **Anteilig nach Zielbetrag** (Standard) deckt beide Ziele zu 50 %. Sie erhalten 50 € und 100 €. Einzelne Cent gehen an die Ziele mit dem größten Nachkommaanteil, bei Gleichstand in Eingabereihenfolge.
- **Gleiche Beträge** gibt beiden Zielen je 75 €. Sobald ein Ziel gedeckt ist, teilen sich die übrigen Ziele den Rest. Bei 250 € wären es also 100 € und 150 €. Einzelne Cent gehen in Eingabereihenfolge an noch offene Ziele.

Die Empfängeroption **Gleich aufteilen** verteilt den finanzierten Betrag eines einzelnen Ziels auf alle Personen. Dabei bleiben unteilbare Cent auf dem Gemeinschaftskonto.

Für den Restbetrag gibt es zusätzlich die Option **Persönliche Beträge angleichen**. Damit erhalten zuerst die Personen mit den niedrigsten bisherigen Gesamtbeträgen aus dem Haushaltseinkommen Geld, bis alle gleichauf sind. Danach wird der Rest gleichmäßig verteilt. Die Reststufe zeigt den Anteil jeder Person.

Für eine einmalige Zahlung wie einen Bonus wählst du beim Anlegen oder Bearbeiten der persönlichen Einkommensquelle **Einmalig (nur für diesen Monat)**. Sie zählt im aktuellen Monat ganz normal zum Einkommen der Person und ist in der Liste als **einmalig** gekennzeichnet.

**Archiv → Neuen Monat anlegen** übernimmt die Stufen, wiederkehrenden Einkommensquellen und wiederkehrenden Zuschüsse aus dem neuesten Monat. Einmalige Einkommensquellen, einmalige Zuschüsse und Sondereinnahmen bleiben im bisherigen Monat. Änderungen im neuen Monat lassen frühere Abrechnungen unverändert.

### Zweckgebundene Zuschüsse

Wenn du für bestimmte Ausgaben Geld direkt auf dein persönliches Konto bekommst, trage es nur als Zuschuss ein. Lass es bei deinem normalen Einkommen und den Sondereinnahmen weg.

1. Lege ein festes Ziel mit dir als Empfänger an oder nutze ein vorhandenes. Bei Actual Budget können bezuschusste und andere Ausgaben dieselbe Priorität behalten.
2. Wähle **Einnahmen → Zweckgebundenen Zuschuss hinzufügen**. Wähle das persönliche Ziel aus und gib Bezeichnung und Betrag ein. Zuschüsse gelten standardmäßig nur für diesen Monat. Für monatliche Zahlungen aktiviere **Wiederkehrend (in neue Monate übernehmen)**. Klicke auf **Übernehmen**.
3. Unter **Ziele nach Priorität** siehst du den ursprünglichen Zielbetrag, den Zuschuss und den verbleibenden Bedarf. Du kannst mehrere Zuschüsse für dasselbe Ziel erfassen und jeden Eintrag unter **Einnahmen** ändern oder entfernen. Wiederkehrende Zuschüsse bleiben beim Anlegen eines Monats mit demselben Ziel verknüpft.

Beispiel mit 1.000 € Haushaltseinkommen und zwei Personen. Actual meldet für deine Fixkosten 300 €. Davon haben deine Eltern bereits 80 € für ein Ticket überwiesen. Für dich bleiben 220 € aus dem Einkommen zu finanzieren. Hat die andere Person ebenfalls 220 € Fixkosten und gibt es keine weiteren Ziele, bleiben 560 € Taschengeld. Mit **Persönliche Beträge angleichen** bekommt ihr davon je 280 €. Die 80 € bleiben zusätzlich für das Ticket auf deinem Konto.

Auch bei knappem Einkommen verteilt die Stufe nur den verbleibenden Bedarf. Beim Aktualisieren von Actual bleibt der Zuschuss erhalten. Übersteigt er den Zielbetrag, bleibt der Überschuss zweckgebunden auf dem persönlichen Konto und fließt weder in andere Ziele noch in die Überweisungen ein.

### Actual Budget verbinden

Die Integration wurde mit Actual Server und `@actual-app/api` 26.12.0 getestet. Sie verwendet die monatliche Vorschau der [Budgetautomationen](https://actualbudget.org/docs/experimental/budget-automation/).

1. Setze `ACTUAL_SERVER_URL=https://actual.example.org` in der Umgebung von Monatsabrechnung. Bei Docker Compose gehört der Eintrag in die `.env` neben `compose.yaml`. Starte den Dienst mit der geänderten Konfiguration neu. Der Server muss aus dem Container erreichbar sein.
2. Erstelle in jedem Actual-Budget unter **Einstellungen → Allgemein → Sicherheit → API-Schlüssel** einen [eigenen Schlüssel](https://actualbudget.org/docs/api/#api-keys). Kopiere die **Sync-ID** aus den erweiterten Einstellungen. Verwende die Sync-ID des Budgets, nicht die lokale Datei-ID.
3. Verbinde die Budgets in den Einstellungen oder über die unten beschriebene Umgebungsvariable. Beide Wege lassen sich kombinieren. Unter **Einstellungen → Actual Budget → Budget verbinden** gibst du Name, Sync-ID und API-Schlüssel ein. Bei Ende-zu-Ende-Verschlüsselung brauchst du auch das Verschlüsselungspasswort des Budgets. **Prüfen und speichern** testet den Zugriff.
4. Wähle im Abrechnungsmonat **Stufe hinzufügen → Quelle des Zielbetrags → Actual Budget**. Wähle für jedes Ziel den Empfänger, das Budget und eine oder mehrere Prioritäten. Mehrere Prioritäten in einem Ziel ergeben zusammen einen Zielbetrag.
5. Mit **+ Ziel hinzufügen** kannst du weitere Ziele auf dieselbe Stufe setzen. Wähle die Verteilung, prüfe die Zielbeträge und speichere die Stufe. Im Beispiel teilen sich die beiden persönlichen Ziele der ersten Stufe das verfügbare Einkommen, bevor die zweite Stufe Geld erhält.

| Stufe | Budget | Prioritäten | Empfänger |
| --- | --- | --- | --- |
| 1 | Persönlich A | 0 und 1 | Person 1 |
| 1 | Persönlich B | 0 | Person 2 |
| 2 | Persönlich A | 2 | Person 1 |
| 3 | Haushalt | 0 und 1 | Gemeinschaftskonto |

Die Stufenreihenfolge bestimmt die Verteilung. Jede Kombination aus Budget und Priorität kann pro Monat einmal vorkommen. Maßgeblich sind die von Actual für den Monat berechneten Beträge je Automation, unabhängig vom bereits budgetierten Betrag. Die App berücksichtigt sichtbare Ausgabenkategorien. Obergrenzen wirken innerhalb ihrer Kategorie. Langfristige Ziele und Restverteilungen ohne Priorität werden nicht als eigene Beträge summiert. Für den verbleibenden Überschuss steht die manuelle Reststufe zur Verfügung. Ältere Textvorlagen müssen in Actual in Automationen umgewandelt sein.

Beim Öffnen eines Entwurfs und über **Actual aktualisieren** werden die Beträge neu geladen. Ein neuer Monat übernimmt die Auswahl, berechnet aber eigene Beträge. Beim Abschließen ruft der Server alle verknüpften Budgets nochmals ab. Scheitert ein Abruf oder fehlt eine ausgewählte Priorität, bleibt die Abrechnung offen. Abgeschlossene Monate verwenden ausschließlich die gespeicherten Beträge, auch nach einem Wechsel des API-Schlüssels oder einer Trennung. Erst das ausdrückliche Wiederöffnen als Entwurf aktiviert die Aktualisierung erneut.

### Schreibgeschützte Actual-Budgets

Mit `ACTUAL_BUDGETS_JSON` kannst du für denselben Actual-Server mehrere Verbindungen vorgeben. Für Docker Compose trägst du das JSON-Objekt in einer Zeile in die `.env` ein.

```dotenv
ACTUAL_SERVER_URL=https://actual.example.org
ACTUAL_BUDGETS_JSON='{"budgets":[{"name":"Haushalt","syncId":"id-1","apiKey":"key-1"},{"name":"Privat","syncId":"id-2","apiKey":"key-2","encryptionPassword":"passwort"}]}'
```

Jeder Eintrag braucht `name`, `syncId` und `apiKey` als Zeichenketten. Ergänze `encryptionPassword` nur bei verschlüsselten Budgets. Bei ungültigem JSON, fehlerhaften Einträgen oder mehrfacher Sync-ID in der Liste zeigt die App einen Konfigurationsfehler an. Nach Änderungen übernimmst du die neuen Werte mit `docker compose up -d --force-recreate`. Ohne Docker setzt du die Variablen in der Umgebung des Node-Prozesses und startest ihn neu.

Die Budgets sind in allen Stufen auswählbar. Unter **Einstellungen → Actual Budget** sind die vorgegebenen Verbindungen schreibgeschützt. Bei gleicher Sync-ID hat die Umgebungsvariable Vorrang. Die gespeicherte Verbindung bleibt erhalten und ist wieder verfügbar, sobald du den Eintrag aus der Umgebungsvariable entfernst und die App neu startest.

### Betrieb und Sicherung von Actual-Verbindungen

Der Abruf läuft in einem eigenen Node-Prozess mit einer temporären Kopie des Budgets. Die App führt keine Budgetierungen in Actual aus. Bei einer manuellen Installation muss das Verzeichnis `actual/` neben `build/` und `node_modules/` liegen. Starte die App aus diesem Projektverzeichnis.

Nutze HTTPS und schütze die App mit OIDC oder dem HTTP-Basisschutz. Alle Haushaltsmitglieder mit Zugriff können manuelle Verbindungen verwalten und Prioritätssummen abrufen.

- Die Zugangsdaten aus `ACTUAL_BUDGETS_JSON` stehen im Klartext in der Serverumgebung. Schütze die `.env` und den Zugriff auf die Containerkonfiguration. Die App übernimmt diese Zugangsdaten nicht in SQLite.
- Für manuell gespeicherte Verbindungen verschlüsselt die App API-Schlüssel und Verschlüsselungspasswörter in SQLite. Sichere die automatisch erstellte Datei `<DATABASE_PATH>.actual-key` getrennt und geschützt. Bei einem Umzug mit SQLite wird diese Datei zum Entschlüsseln benötigt.
- JSON-Sicherungen enthalten die Zuordnungen und festgeschriebenen Beträge, aber keine Zugangsdaten. Auf einer frischen Installation lassen sich die Budgets mit derselben Sync-ID erneut verbinden.

### Bestehende Daten

Vorhandene Stufen behalten die anteilige Verteilung. Bisherige Actual-Verknüpfungen werden automatisch dem jeweiligen Einzelziel zugeordnet. Abgeschlossene Monate behalten die festgeschriebenen Beträge.

Die App liest ältere SQLite-Daten und JSON-Sicherungen automatisch ein. Der bisherige Monatsbetrag jeder Person wird zu einer Quelle namens **Einkommen**. In Entwürfen kannst du sie umbenennen. Beim nächsten Speichern schreibt die App das neue Datenformat (Version 3).

Bei Daten aus Version 1 werden Gemeinschaftskosten, persönliche Bedarfe und vorhandene Sparziele in dieser Reihenfolge zu Stufen. Das bisherige Taschengeld wird zur Reststufe mit der bisherigen Verteilungsmethode. Bei einem früheren Defizit zeigt die App auch im Archiv die tatsächlich finanzierbaren Beträge und den Fehlbetrag.

## Lokale Entwicklung

Voraussetzungen: Node.js 22 oder neuer.

```bash
npm ci
cp .env.example .env
npm run dev
```

Die App läuft anschließend normalerweise unter `http://localhost:5173`.

## Produktion ohne Docker

```bash
npm ci
npm run build
DATABASE_PATH=./data/monatsabrechnung.db \
APP_USERNAME=mein-benutzer \
APP_PASSWORD=ein-langes-passwort \
npm start
```

Der Node-Server lauscht standardmäßig auf Port 3000. Die SQLite-Datei liegt im konfigurierten `DATABASE_PATH`.

## Produktion mit Docker Compose

Optional eine `.env` neben `compose.yaml` erstellen:

```dotenv
APP_USERNAME=mein-benutzer
APP_PASSWORD=ein-langes-passwort
```

Danach:

```bash
docker compose up -d --build
```

Die App ist unter `http://localhost:3000` erreichbar. Die Datenbank wird im lokalen Ordner `data/` gespeichert und bleibt bei Container-Updates erhalten.

## OIDC-Anmeldung

Die App kann über einen beliebigen OpenID-Connect-Provider geschützt werden.
Beim Provider muss folgende Callback-URL registriert werden:

```text
https://abrechnung.example.org/auth/callback
```

Beispiel für die `.env` neben `compose.yaml`:

```dotenv
OIDC_ISSUER=https://login.example.org/application/o/monatsabrechnung/
OIDC_CLIENT_ID=monatsabrechnung
OIDC_CLIENT_SECRET=ein-langes-client-secret
OIDC_REDIRECT_URI=https://abrechnung.example.org/auth/callback

# Einfacher Claim, zum Beispiel: { "groups": ["familie", "finanzen"] }
OIDC_GROUPS_CLAIM=groups
OIDC_ALLOWED_GROUPS=familie,finanzen

OIDC_SCOPES=openid profile email
OIDC_CLIENT_AUTH_METHOD=client_secret_basic
OIDC_SESSION_TTL_SECONDS=43200
```

`OIDC_GROUPS_CLAIM` unterstützt auch verschachtelte Claim-Pfade. Für einen
Keycloak-Claim wie `{ "realm_access": { "roles": ["familie"] } }` kann
beispielsweise `realm_access.roles` verwendet werden.

Ein Benutzer erhält Zugriff, wenn mindestens eine seiner Gruppen exakt mit
einem Eintrag in `OIDC_ALLOWED_GROUPS` übereinstimmt. Mehrere erlaubte Gruppen
werden durch Kommas getrennt. Der Gruppen-Claim muss im ID-Token oder am
UserInfo-Endpunkt des Providers verfügbar sein; falls dafür ein zusätzlicher
Scope nötig ist, wird er zu `OIDC_SCOPES` ergänzt.

OIDC hat Vorrang vor `APP_USERNAME` und `APP_PASSWORD`. Sind keine OIDC-Werte
gesetzt, bleibt der bisherige optionale HTTP-Basisschutz verfügbar. Für den
Produktivbetrieb sollte `OIDC_REDIRECT_URI` ausdrücklich mit der öffentlichen
HTTPS-Adresse gesetzt werden.

## Sicherung

Es gibt zwei unabhängige Möglichkeiten:

1. Unter **Einstellungen → Datensicherung** eine JSON-Datei exportieren.
2. Bei gestopptem Server die Datei `data/monatsabrechnung.db` kopieren.

Vor einem JSON-Import sollte zusätzlich eine Kopie der SQLite-Datei angelegt werden.

## Prüfungen

```bash
npm run check
npm test
npm run build
```
