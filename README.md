# zd-c bot

Eigenständiger Discord-Bot mit Musikwiedergabe im Sprachkanal, Ticketsystem, Minispielen mit virtueller Währung, Serververwaltung und Audit-Log. Verwaltung über ein Web-Dashboard.

Status: Entwurf. Die Dokumentation ist fertig, der Code ist noch nicht geschrieben.

## Funktionsübersicht

- **Musik:** Play, Stop, Pause, Überspringen, Queue, Playlists, Teilen. Quellen YouTube und Spotify (Spotify nur als Metadatenquelle).
- **Tickets:** Panels mit Kategorien, Ticket per Button, Support-Gruppen, Verwalten, Schließen mit Transkript.
- **Minispiele:** Casino (Blackjack, Roulette) und Bank mit virtueller Währung, ohne Echtgeld-Bezug.
- **Management:** Auto-Rollen, Auto-Mod (Spam, Links, Wortfilter, Massen-Erwähnungen, Raid-Schutz), Join- und Leave-Audit, Benutzer bearbeiten, Erkennung von Profiländerungen.
- **Audit-Log:** Protokoll der Aktionen, mit Filter und Export.
- **Web-Dashboard:** Alle Module verwaltbar, Anmeldung über Discord. Nur über HTTPS erreichbar.
- **Konfiguration per Slash-Commands:** Alle Einstellungen, die das Dashboard kann, auch per `/einstellungen` im Discord. Dashboard und Befehle schreiben in dieselbe Datenbank.
- **Web-Dashboard (Zugang):** Zugang für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf dem jeweiligen Server (Server-Eigentümer immer). Mehrere Server, Deutsch und Englisch.

Details: [CONCEPT.md](CONCEPT.md).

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

## Konfiguration (`.env`)

Vorlage: `.env.example`. Die echte `.env` gehört nicht ins Repo.

Die Variablen sind in [TECHNICAL.md](TECHNICAL.md), Abschnitt 7 beschrieben.

## Betrieb

Noch nicht festgelegt: Start, Update, Logs und Backup. Die Befehle werden beim Aufsetzen ergänzt.

## Sicherheit

- Keine Tokens, Secrets oder Passwörter im Repo.
- Zugangsdaten nur über `.env`.
- Nur das Dashboard veröffentlicht einen Port (`DASHBOARD_PORT`). Bot, Lavalink und Datenbank sind nicht von außen erreichbar.
- Das Dashboard ist nur über HTTPS erreichbar. Der Stack enthält keinen Reverse-Proxy und kein TLS. Das Dashboard stellt nur HTTP auf `DASHBOARD_PORT` bereit. Lege in deinem eigenen Proxy (z. B. Nginx Proxy Manager) mit Zertifikat einen Eintrag an, der auf `DASHBOARD_PORT` zeigt. In der `.env` setzt du `PUBLIC_URL` (Pflicht, `https://…`) und `TRUST_PROXY=true`. Ohne gültige `PUBLIC_URL` startet das Dashboard nicht.
- Casino und Bank arbeiten nur mit virtueller Währung (CONCEPT.md, Abschnitt 5).
- Datenschutz: CONCEPT.md, Abschnitt 11. Es gibt keine automatische Löschung. Löschwünsche laufen über das Ticket in der Kategorie „Datenschutz“. Der Betreiber des Bots ist selbst für den Datenschutz verantwortlich.

## Repository

- GitHub: https://github.com/ZockerDream/zd-c-bot
- Arbeitsbranch: `develop`

## Weitere Doku

- [CONCEPT.md](CONCEPT.md): das *Was* (Funktionen und Entscheidungen)
- [TECHNICAL.md](TECHNICAL.md): das *Wie* (Aufbau, Daten, Deployment)
- [AGENTS.md](AGENTS.md): Anleitung für KI-Assistenten
