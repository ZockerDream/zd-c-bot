# zd-c bot

Eigenständiger Discord-Bot mit Musikwiedergabe im Sprachkanal, Ticketsystem, Minispielen mit virtueller Währung, Serververwaltung und Audit-Log. Verwaltung über ein Web-Dashboard.

Status: Der Bot ist gebaut. Alle Module (Einstellungen, Mitglieder und Moderation, Bank, Casino, Tickets, Auto-Mod, Auto-Rollen, Musik, Audit-Log, Nutzerdaten) sind als Befehle und Aktionen vorhanden (Bot fertig, Dashboard offen). Das Web-Dashboard ist noch nicht gebaut, bisher gibt es nur eine Platzhalterseite. Die Befehle sind nicht live in Discord getestet (siehe Abschnitt Tests). Details: [TECHNICAL.md](TECHNICAL.md), Abschnitt 8.

## Funktionsübersicht

- **Musik:** Play, Stop, Pause, Überspringen, Queue, Playlists, Teilen. Quellen YouTube und Spotify (Spotify nur als Metadatenquelle).
- **Tickets:** Panels mit Kategorien, Ticket per Button, Support-Gruppen, Verwalten, Schließen mit Transkript.
- **Minispiele:** Casino (Blackjack, Roulette) und Bank mit virtueller Währung, ohne Echtgeld-Bezug.
- **Management:** Auto-Rollen, Auto-Mod (Spam, Links, Wortfilter, Massen-Erwähnungen, Raid-Schutz), Join- und Leave-Audit, Mitglieder-Seite (Suche, Rollen, Moderation: Warnen, Timeout, Kick, Bann, Aufheben, Verlauf), Erkennung von Profiländerungen.
- **Audit-Log:** Protokoll der Aktionen, mit Filter und Export (Dashboard und `/log`).
- **Web-Dashboard:** Alle Module verwaltbar, Anmeldung über Discord. Nur über HTTPS erreichbar.
- **Dashboard-Parität:** Alles, was das Dashboard kann, geht auch per Slash-Command (Gruppen wie `/einstellungen`, `/mod`, `/log`). Es gibt keine Dashboard-only-Funktionen. Dashboard und Befehle führen dieselbe Aktion aus und schreiben in dieselbe Datenbank.
- **Web-Dashboard (Zugang):** Zugang für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf dem jeweiligen Server (Server-Eigentümer immer). Mehrere Server, Deutsch und Englisch.

Details: [CONCEPT.md](CONCEPT.md).

## Befehle

Slash-Befehle, nach Bereich (Details: [CONCEPT.md](CONCEPT.md), Abschnitt 9):

- `/ping`: Lebenszeichen des Bots
- `/einstellungen`: Einstellungen je Kategorie, ohne Angaben als Panel
- `/musik`, `/ticket`, `/bank`, `/casino`: Musik, Tickets, Konto und Minispiele
- `/mitglied`, `/mod`, `/automod`, `/autorollen`: Mitglieder, Moderation, Auto-Mod und Auto-Rollen
- `/log`, `/nutzerdaten`: Audit-Log und Löschwünsche (Löschen nur mit Bestätigung)

## Architektur

Vier Dienste in Docker Compose: `bot` (Discord), `dashboard` (API und Weboberfläche), `lavalink` (Audio-Server) und `db` (PostgreSQL).

```mermaid
flowchart LR
    Nutzer["Discord-Nutzer"] --> Discord["Discord-API"]
    Discord <--> Bot["bot"]
    Bot <--> Lavalink["lavalink"]
    Bot <--> DB[("db (PostgreSQL)")]
    Dashboard["dashboard"] <--> DB
    Dashboard -- "Live-Aktionen (interne HTTP-API)" --> Bot
    Browser["Browser des Admins"] -- "HTTP, DASHBOARD_PORT" --> Dashboard
```

Details: [TECHNICAL.md](TECHNICAL.md).

## Installation

### Developer-Portal einrichten

1. Auf https://discord.com/developers/applications eine Anwendung anlegen.
2. Unter „Bot“ den Bot anlegen und das Token erzeugen. Das Token wird nur einmal angezeigt.
3. Unter „Bot“ die privilegierten Intents aktivieren: **Server Members Intent** und **Message Content Intent**. Ab 100 Servern ist die Discord-Verifizierung nötig.
4. Unter „OAuth2“ die Redirect-URL eintragen: `<PUBLIC_URL>/auth/callback`, z. B. `https://bot.example.de/auth/callback`. Die Adresse steht nicht im Code. Du legst sie in der `.env` als `PUBLIC_URL` fest. Es dürfen mehrere Redirect-URLs eingetragen sein.
5. Unter „OAuth2“ das Client-Secret erzeugen.
6. Einladungslink mit den Bereichen `bot` und `applications.commands` erzeugen. Die Bot-Berechtigungen stehen in [TECHNICAL.md](TECHNICAL.md), Abschnitt 6.2.

### Repository

```bash
git clone git@github.com:ZockerDream/zd-c-bot.git
cd zd-c-bot
cp .env.example .env   # Werte eintragen, siehe unten
```

Voraussetzungen auf dem Host: Docker mit Compose-Plugin. Für Build und Typprüfung ohne Docker: Node.js 22 oder neuer und pnpm über corepack (`corepack enable`).

## Konfiguration (`.env`)

Vorlage: `.env.example`. Die echte `.env` gehört nicht ins Repo.

- Jeden Platzhalter ersetzen, der mit `<` beginnt. Bot und Dashboard lehnen Platzhalter ab und brechen beim Start mit einer Fehlermeldung ab.
- `PUBLIC_URL` muss mit `https://` beginnen. Ohne gültige Adresse startet das Dashboard nicht.
- `DEV_GUILD_ID` ist optional. Gesetzt: Befehle nur auf diesem Server registriert (sofort sichtbar). Leer: global.
- Ohne gültige `.env` startet weder der Bot noch das Dashboard. `docker compose up` meldet dann fehlende Variablen (`POSTGRES_*`, `LAVALINK_PASSWORD`, `DASHBOARD_PORT`).

Die Variablen sind in [TECHNICAL.md](TECHNICAL.md), Abschnitt 7 beschrieben.

## Betrieb

Alle Befehle aus dem Repo-Verzeichnis.

```bash
# Start (baut die Images für bot und dashboard neu, startet alle vier Dienste)
docker compose up -d --build

# Status der Dienste
docker compose ps

# Logs (Strg+C beendet nur die Anzeige, nicht den Dienst)
docker compose logs -f bot
docker compose logs -f dashboard

# Stopp (Datenbank-Volume bleibt erhalten)
docker compose down

# Update auf den neuesten Stand im Branch
git pull
docker compose up -d --build
```

- Migrationen laufen beim Start von Bot und Dashboard automatisch. Ein manueller Schritt ist nicht nötig.
- Das Dashboard ist unter `DASHBOARD_PORT` auf dem Host erreichbar (HTTP). Für den Zugriff per HTTPS braucht es einen eigenen Reverse-Proxy mit Zertifikat (siehe Abschnitt Sicherheit).
- Backup: noch nicht eingerichtet. Die Daten liegen im Docker-Volume `zd-c-bot_db-data`. Vor `docker compose down -v` ist das Volume nicht mehr zu retten (`-v` löscht es).

## Tests

Die Tests (Vitest) laufen gegen eine Wegwerf-PostgreSQL. Start:

```bash
docker run -d --name zdc-test-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test -p 55432:5432 postgres:17
pnpm --filter @zdc/bot test
```

Die Verbindung steht in `TEST_DATABASE_URL` (Vorgabe `postgres://test:test@localhost:55432/test`).

## Sicherheit

- Keine Tokens, Secrets oder Passwörter im Repo.
- Zugangsdaten nur über `.env`.
- Nur das Dashboard veröffentlicht einen Port (`DASHBOARD_PORT`). Bot, Lavalink und Datenbank sind nicht von außen erreichbar.
- Das Dashboard ist nur über HTTPS erreichbar. Der Stack enthält keinen Reverse-Proxy und kein TLS. Das Dashboard stellt nur HTTP auf `DASHBOARD_PORT` bereit. Lege in deinem eigenen Proxy (z. B. Nginx Proxy Manager) mit Zertifikat einen Eintrag an, der auf `DASHBOARD_PORT` zeigt. In der `.env` setzt du `PUBLIC_URL` (Pflicht, `https://…`) und `TRUST_PROXY=true`. Ohne gültige `PUBLIC_URL` startet das Dashboard nicht.
- Casino und Bank arbeiten nur mit virtueller Währung (CONCEPT.md, Abschnitt 5).
- Das Dashboard hat noch keine Anmeldung und zeigt derzeit nur den Bot-Status. Die Anmeldung über Discord ist noch nicht gebaut; bis dahin keine Verwaltungsfunktionen darüber erwarten.
- Datenschutz: CONCEPT.md, Abschnitt 11. Es gibt keine automatische Löschung. Löschwünsche laufen über das Ticket in der Kategorie „Datenschutz“. Der Betreiber des Bots ist selbst für den Datenschutz verantwortlich.

## Repository

- GitHub: https://github.com/ZockerDream/zd-c-bot
- Arbeitsbranch: `develop`

## Weitere Doku

- [CONCEPT.md](CONCEPT.md): das *Was* (Funktionen und Entscheidungen)
- [TECHNICAL.md](TECHNICAL.md): das *Wie* (Aufbau, Daten, Deployment)
- [AGENTS.md](AGENTS.md): Anleitung für KI-Assistenten
