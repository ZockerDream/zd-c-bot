# zd-c bot – Anleitung für KI-Assistenten

Diese Datei gilt für jede KI, die an diesem Projekt weiterarbeitet (`CLAUDE.md` verweist nur hierher). Sie ist die maßgebliche Quelle für Anforderungen, Regeln und Testablauf; halte sie bei jeder Änderung aktuell.

## Einstieg in eine neue Sitzung

1. Diese Datei ganz lesen, danach bei Bedarf [CONCEPT.md](CONCEPT.md) und [TECHNICAL.md](TECHNICAL.md).
2. `git status -sb`, `git log --oneline -5` und `git branch -a` prüfen: Es kann unfertige Arbeit oder ein offener Feature-Branch existieren.
3. Die Punkte unter „Offene Punkte“ am Ende kennen, bevor du dort etwas änderst oder neu erfindest.
4. Vor dem Abschluss einer Änderung: Tests laufen lassen (siehe „Testen“) und Doku mitpflegen. Ergebnisse ehrlich berichten, auch Fehlschläge und Nicht-Getestetes.

Kurzbeschreibung: Eigenständiger Discord-Bot (Musik im Sprachkanal, Tickets, Minispiele mit virtueller Währung, Management, Audit-Log), verwaltbar über ein Web-Dashboard. Status: Entwurf, Dokumentation steht, Code noch nicht.

## Arbeitsweise

- Repo: `ZockerDream/zd-c-bot`, Arbeitsbranch `develop`. Push per SSH.
- Commit-Identität: `timpner <timpner@zd-c.com>`.
- Keine Zugangsdaten, Tokens oder `.env`-Dateien einchecken. Nur `.env.example` gehört ins Repo.
- Antworten und Doku auf Deutsch.
- Doku (README, CONCEPT, TECHNICAL, diese Datei) bei jeder relevanten Änderung mitpflegen.

## Modellwahl

- **Opus** als Advisor: vor größeren Entscheidungen und vor dem Abschluss um Rat fragen.
- **Sonnet** für Code: Programmieren, Ändern, Fehlersuche, Tests.
- **Haiku** für Text, Doku und Recherche: README, CONCEPT, TECHNICAL, Kommentare, Suche im Netz oder Repo.
- Bei Unteragenten das passende Modell mitgeben (`model`: `opus`, `sonnet`, `haiku`).

## Stack

Festgelegt (Stand 2026-12-19, siehe CONCEPT.md, Abschnitt 2):

- Node.js (aktuelle LTS), nicht Bun, wegen Voice. TypeScript.
- discord.js v14, nur Slash-Commands.
- Musik: Lavalink als separater Audio-Server, Anbindung über Shoukaku. Spotify nur als Metadatenquelle, Suche auf YouTube.
- PostgreSQL, nicht SQLite, immer als Container im Compose-Stack (keine externe Datenbank). Jede Tabelle mit `guild_id`; mehrere Server werden unterstützt. Texte in Sprachdateien (Deutsch und Englisch), nie im Code.
- Dashboard-Adresse nie im Code festschreiben: Port über `DASHBOARD_PORT`. Das Dashboard ist nur über HTTPS erreichbar: `PUBLIC_URL` (Pflicht, `https://…`), Redirect-URL immer `<PUBLIC_URL>/auth/callback`. Proxy-Header nur mit `TRUST_PROXY=true` vertrauen (Vorgabe). Kein Proxy im Stack; der Betreiber setzt seinen eigenen Proxy mit Zertifikat davor. Das Dashboard startet nicht ohne gültige `PUBLIC_URL`.
- Dashboard-Login per Discord OAuth2. Zugriff pro Server nur mit Rolle „zd-c bot verwaltung“ (Prüfung über die gespeicherte Rollen-ID in `guild_settings`, nicht über den Namen) oder Server-Eigentümer.
- pnpm-Monorepo: `apps/bot`, `apps/dashboard`, `packages/shared`, `packages/db`.
- Docker Compose mit vier Diensten: `bot`, `dashboard`, `lavalink`, `db`.

Auf Empfehlung festgelegt (Auftraggeber hat die Wahl der Technik freigegeben): React mit Vite und TypeScript, Fastify, Drizzle (TECHNICAL.md, Abschnitt 1).

## Fallstricke

Harte Randbedingungen. Sie gelten für jede Änderung:

- **Glücksspiel:** Casino und Bank sind ausschließlich virtuelle Währung. Kein Echtgeld-Einsatz, keine Auszahlung, kein Tausch gegen echte Werte, kein Kauf der Währung mit Echtgeld (deutsches Glücksspielrecht).
- **Bank nur über das Ledger:** Jede Saldoänderung ist ein unveränderlicher Eintrag im Buchungsbuch mit Saldo-Prüfung. Keine direkte Änderung des Saldos. Buchungen atomar und idempotent. Das Dashboard bucht nur über dieselbe Ledger-Funktion wie der Bot. Einzige Ausnahme: Anonymisierung der Nutzer-ID beim Löschwunsch (CONCEPT.md, Abschnitt 11).
- **Zufall:** Ergebnisse von Blackjack und Roulette serverseitig mit einem kryptografischen Zufallsgenerator. Nie im Client.
- **Limits und Cooldowns:** Einsatz pro Runde, Tageslimit, Cooldowns für Täglich, Spiele und Überweisungen.
- **YouTube:** Wiedergabe durch Bots verstößt gegen die YouTube-Nutzungsbedingungen und kann jederzeit blockiert werden. Als Risiko behandeln. Alternativen: eigene Dateien, Radio-Streams.
- **Spotify:** nicht streamen. Nur Metadaten auflösen und auf YouTube suchen.
- **DSGVO:** Audit-Log und Ticket-Transkripte enthalten personenbezogene Daten. Keine automatische Löschung. Löschung nur manuell im Dashboard. Löschwünsche über das Ticket der Kategorie „Datenschutz“ nach CONCEPT.md, Abschnitt 11 (Nachrichteninhalte entfernen, Ledger anonymisieren).
- **Privilegierte Intents:** `GuildMembers` und `MessageContent` sind im Developer Portal zu aktivieren. Ohne sie fehlen Beitritte, Rollenänderungen und Nachrichteninhalte. Ab 100 Servern ist die Discord-Verifizierung nötig.
- **Profiländerungen:** Avatar- und Namensänderungen über `guildMemberUpdate` und `userUpdate`. Für `userUpdate` kann der Presence-Intent nötig sein. Beim Aufsetzen prüfen.
- **Audit-Log des Servers:** Wer jemanden gekickt oder eine Rolle geändert hat, steht nur im Discord-Audit-Log. Der Bot braucht dafür „Audit-Log anzeigen“.
- **Rate-Limits:** Discord begrenzt Anfragen pro Route und global. Massenaktionen (Rollen an viele Mitglieder, Massen-Löschen von Nachrichten, Auto-Mod-Löschungen) nur gedrosselt ausführen und 429-Antworten beachten.
- **Discord-IDs:** als `text` oder `bigint` speichern, nie als JavaScript-`number`. Discord-Snowflakes überschreiten den sicheren Ganzzahlbereich.
- **Slash-Command-Registrierung:** Globale Befehle brauchen bis zu einer Stunde bis zur Verbreitung. Für die Entwicklung pro Server registrieren. Beim Entfernen eines Befehls prüfen, ob er noch registriert ist. Die Registrierungsstrategie wird beim Aufsetzen festgelegt.
- **Einstellungen nur über die gemeinsame Einstellungsschicht:** Jede Einstellung nur über die gemeinsame Einstellungsschicht in `packages/shared` ändern, nie getrennt in Bot und Dashboard. Dashboard und Slash-Commands (`/einstellungen`) müssen identisch wirken (TECHNICAL.md, Abschnitt 5.2).
- **Geheimnisse:** `DISCORD_TOKEN`, `CLIENT_SECRET`, `SESSION_SECRET`, `BOT_INTERNAL_SECRET`, `LAVALINK_PASSWORD` nie im Repo, nie in Logs.

## Testen

**Geplant, noch nicht eingerichtet.**

- Unit-Tests: Vitest (Vorschlag).
- Integrationstests gegen PostgreSQL, Wegwerf-Container.
- Bank-Ledger-Tests (Saldo, Idempotenz, Rollback, parallele Buchungen) sind als Schwerpunkt vorgesehen.
- Befehle für Tests, Lint, Build und Start: werden beim Aufsetzen ergänzt. Diese Datei dann aktualisieren.

## Anforderungen

Wünsche des Auftraggebers vom 2026-12-19:

- **Music Player:** Play/Stop, Spotify/YouTube, Playlists, Queue, Share.
- **Ticket Bot:** Ticket erstellen, Tickets verwalten, Support-Gruppen und Ähnliches.
- **Minispiele:** Casino (Blackjack, Roulette), Banking-System.
- **Management:** Auto-Rollen; Auto-Mod mit Join/Leave-Audit, Benutzer bearbeiten, Erkennung von Avatar- und Namensänderungen und Ähnlichem.
- **Log:** Audit-Log für wirklich alles.
- **Dashboard:** Alles muss über ein Web-Dashboard verwaltbar sein.
- **Eigenständigkeit:** Der Bot ist 100 % eigenständig, ohne Anbindung an andere Projekte.
- Start: zuerst die Dokumentation schreiben.

### Entschieden (2026-12-19)

- Mehrere Server: alles pro `guild_id`, Einstellungen je Server im Dashboard und per Befehl.
- Musik „Share“: beides. Playlist mit anderen Nutzern teilen (Share-Code/Link oder Freigabe an Nutzer/Server) und „Now Playing“-Karte im Kanal posten.
- Währung „ZD-Coins“, Startguthaben 50000 (Standardwert pro Server, im Dashboard änderbar).
- Sprache: Deutsch und Englisch. Pro Server einstellbar, pro Nutzer optional. Dashboard zweisprachig.
- HTTPS ist Pflicht (2026-12-19): Der Benutzer erreicht das Dashboard nur über HTTPS. Die Adresse steht in der `.env` als `PUBLIC_URL` (Pflicht, `https://…`). Der Stack enthält keinen Proxy und kein TLS; der Betreiber setzt einen eigenen Proxy mit Zertifikat davor. `TRUST_PROXY=true` (Vorgabe). Cookies immer `Secure`, `HttpOnly`, `SameSite=Lax`. Redirect-URL `<PUBLIC_URL>/auth/callback`, im Developer Portal vom Benutzer eingetragen. Direkter Zugriff per `http://ip:port` wird nicht unterstützt.
- Konfiguration per Slash-Commands (2026-12-19): Alles, was das Dashboard einstellen kann, auch per `/einstellungen` im Discord. Befehle nur für Rolle „zd-c bot verwaltung“ und Server-Eigentümer, Prüfung im Bot. Jede Änderung mit Audit-Quelle `command` oder `dashboard`. Komplexe Bearbeitung bleibt Dashboard-only (CONCEPT.md, Abschnitt 9).
- Musikquellen: YouTube und Spotify. Spotify nur als Metadaten, Wiedergabe über YouTube. Risiko bleibt als Hinweis.
- Dashboard-Live-Aktionen: interne HTTP-API des Bots (`BOT_INTERNAL_SECRET`, nur Docker-Netz). LISTEN/NOTIFY verworfen. Live-Anzeigen per SSE oder WebSocket.
- Aufbewahrung: kein automatisches Löschen, nur manuell im Dashboard.
- Dashboard-Login per Discord OAuth2. Zugriff nur für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf dem jeweiligen Server, Server-Eigentümer immer. Rollen-ID pro Server gespeichert, neu zuweisbar. Ersetzt die Regel „Server verwalten oder konfigurierte Rolle“.
- Löschwünsche über die feste Ticket-Kategorie „Datenschutz“. Der Admin bearbeitet sie im Dashboard unter „Nutzerdaten“. Der Slash-Command `/datenschutz` entfällt.
- Rolle „zd-c bot verwaltung“: Der Bot legt sie automatisch an, sobald er zu einem Server hinzugefügt wird (braucht „Rollen verwalten“).
- Redirect (2026-12-19): immer `<PUBLIC_URL>/auth/callback`, vom Benutzer im Developer Portal eingetragen. Nicht aus der Anfrage gebildet.
- Frontend und ORM auf Empfehlung festgelegt: React + Vite + TypeScript, Fastify, Drizzle. Der Auftraggeber hat die Wahl der Technik freigegeben.

## Offene Punkte

- Keine.
