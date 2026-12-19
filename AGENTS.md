# zd-c bot – Anleitung für KI-Assistenten

Diese Datei gilt für jede KI, die an diesem Projekt weiterarbeitet (`CLAUDE.md` verweist nur hierher). Sie ist die maßgebliche Quelle für Anforderungen, Regeln und Testablauf; halte sie bei jeder Änderung aktuell.

## Einstieg in eine neue Sitzung

1. Diese Datei ganz lesen, danach bei Bedarf [CONCEPT.md](CONCEPT.md) und [TECHNICAL.md](TECHNICAL.md).
2. `git status -sb`, `git log --oneline -5` und `git branch -a` prüfen: Es kann unfertige Arbeit oder ein offener Feature-Branch existieren.
3. Die Punkte unter „Offene Punkte“ am Ende kennen, bevor du dort etwas änderst oder neu erfindest.
4. Vor dem Abschluss einer Änderung: Tests laufen lassen (siehe „Testen“) und Doku mitpflegen. Ergebnisse ehrlich berichten, auch Fehlschläge und Nicht-Getestetes.

Kurzbeschreibung: Eigenständiger Discord-Bot (Musik im Sprachkanal, Tickets, Minispiele mit virtueller Währung, Management, Audit-Log), verwaltbar über ein Web-Dashboard und Slash-Commands (Dashboard-Parität). Status: Der Bot ist gebaut. Alle Module sind als Befehle und Aktionen vorhanden (Status „Bot fertig, Dashboard offen“): Einstellungen, Mitglieder/Moderation, Bank, Casino, Tickets, Auto-Mod, Auto-Rollen, Musik, Audit-Log, Nutzerdaten. Das Dashboard ist noch nicht gebaut (nur Platzhalter); es ist der nächste Schritt. Was im Code tatsächlich vorhanden ist, steht in TECHNICAL.md, Abschnitt 2 und 8.

## Arbeitsweise

- Repo: `ZockerDream/zd-c-bot`, Arbeitsbranch `develop`. Push per SSH.
- Commit-Identität: `timpner <timpner@zd-c.com>`.
- Keine Zugangsdaten, Tokens oder `.env`-Dateien einchecken. Nur `.env.example` gehört ins Repo.
- Antworten und Doku auf Deutsch.
- Doku (README, CONCEPT, TECHNICAL, diese Datei) bei jeder relevanten Änderung mitpflegen.
- Arbeitsverzeichnis: `/opt/docker/zd-c bot`. Der Pfad enthält ein Leerzeichen. In Shell-Befehlen den Pfad immer in Anführungszeichen setzen (`cd "/opt/docker/zd-c bot"`).
- `tsconfig.base.json` setzt `"types": ["node"]` explizit. Diese Zeile nicht entfernen, und in neuen `tsconfig.json` nicht überschreiben, sonst fehlen die Node-Typen.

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
- **DSGVO:** Audit-Log und Ticket-Transkripte enthalten personenbezogene Daten. Keine automatische Löschung. Löschung nur manuell durch einen Admin, im Dashboard oder per Befehl mit Bestätigung. Löschwünsche über das Ticket der Kategorie „Datenschutz“ nach CONCEPT.md, Abschnitt 11 (Nachrichteninhalte entfernen, Ledger anonymisieren).
- **Privilegierte Intents:** `GuildMembers` und `MessageContent` sind im Developer Portal zu aktivieren. Ohne sie fehlen Beitritte, Rollenänderungen und Nachrichteninhalte. Ab 100 Servern ist die Discord-Verifizierung nötig. Nicht privilegiert, aber für Reaktions-Rollen nötig: `GuildMessageReactions`. Alle Intents: TECHNICAL.md, Abschnitt 6.1.
- **Profiländerungen:** Avatar- und Namensänderungen über `guildMemberUpdate` und `userUpdate`. Für `userUpdate` kann der Presence-Intent nötig sein. Beim Aufsetzen prüfen.
- **Audit-Log des Servers:** Wer jemanden gekickt oder eine Rolle geändert hat, steht nur im Discord-Audit-Log. Der Bot braucht dafür „Audit-Log anzeigen“.
- **Rate-Limits:** Discord begrenzt Anfragen pro Route und global. Massenaktionen (Rollen an viele Mitglieder, Massen-Löschen von Nachrichten, Auto-Mod-Löschungen) nur gedrosselt ausführen und 429-Antworten beachten.
- **Discord-IDs:** als `text` oder `bigint` speichern, nie als JavaScript-`number`. Discord-Snowflakes überschreiten den sicheren Ganzzahlbereich.
- **Slash-Command-Registrierung:** Globale Befehle brauchen bis zu einer Stunde bis zur Verbreitung. Ist `DEV_GUILD_ID` gesetzt, registriert der Bot die Befehle nur auf diesem Server (sofort sichtbar), sonst global (`apps/bot/src/index.ts`). Beim Entfernen eines Befehls prüfen, ob er noch registriert ist, auch auf dem Entwicklungsserver.
- **Dashboard-Parität (2026-12-19):** Keine Funktion ist nur im Dashboard oder nur als Befehl verfügbar; es gibt keine Dashboard-only-Funktionen. Jede Funktion ist einmal als Aktion in `packages/shared` bzw. der Service-Schicht definiert (Name, Eingabeschema, Rechteprüfung, Audit-Eintrag, Ergebnis). Dashboard-Route und Slash-Command sind dünne Aufrufer derselben Aktion, nie getrennte Logik. Die Einstellungsschicht ist Teil davon. Das Aktions-Register listet je Aktion beide Wege; der Paritätstest schlägt fehl, wenn einer fehlt (bisher wird nur der Slash-Command geprüft, siehe „Testen“). Neue Funktionen ohne beide Wege gelten als nicht fertig (TECHNICAL.md, Abschnitt 5.2; CONCEPT.md, Abschnitt 9).
- **`/einstellungen` nicht als Unterbefehle bauen:** Kategorie und Option sind Optionen (`kategorie`, `option`, `wert`), damit die Discord-Grenzen für Untergruppen und Auswahllisten nicht greifen. Die Optionen je Kategorie kommen aus dem Schema in `packages/shared`, nicht hart im Befehl. `wert` ist eine Text-Option (STRING) mit Autocomplete (Ja/Nein, Zahlen, Kanal- oder Rollen-ID), kein eigener Typ pro Einstellung. Beide Bedienwege (Optionen und Embed-Panel) nutzen dieselbe Aktion; neue Einstellungen werden nur im Schema ergänzt.
- **Geheimnisse:** `DISCORD_TOKEN`, `CLIENT_SECRET`, `SESSION_SECRET`, `BOT_INTERNAL_SECRET`, `LAVALINK_PASSWORD` nie im Repo, nie in Logs.

## Testen

**Stand: 52 Tests (Vitest) vorhanden.** Sie liegen in `apps/bot/tests` und decken ab: Fundament, Bank-Ledger, Casino, Auto-Mod-Regeln, Warteschlange, Befehle (Discord-Grenzen, Parität Aktion zu Slash-Command), Sprachdateien (Schlüssel und Platzhalter in de und en gleich), Nutzerdaten und Log.

- Befehl: `pnpm --filter @zdc/bot test`. Die Tests laufen gegen eine Wegwerf-PostgreSQL über `TEST_DATABASE_URL` (Vorgabe `postgres://test:test@localhost:55432/test`). Start z. B.: `docker run -d --name zdc-test-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test -p 55432:5432 postgres:17`.
- Der Paritätstest (Aktions-Register) prüft bisher nur, dass jede Aktion einen Slash-Command hat. Die Dashboard-Seite kommt mit dem Dashboard.
- Vor dem Abschluss einer Änderung: `pnpm build`, `pnpm typecheck` und die Tests ausführen und Ergebnisse berichten.
- Nicht live getestet (braucht eine Discord-Verbindung): echter Login, Rollenanlage, Befehlsregistrierung, Sprachkanal und Wiedergabe, Tickets, Auto-Mod und Reaktions-Rollen im Server, Buttons und Menüs. Grund: Im Developer Portal fehlen noch die Intents Server Members und Message Content („Used disallowed intents“).
- Offline geprüft: Typprüfung, Build, Tests, Docker-Images, Lavalink lädt beide Plugins, Suche (`ytsearch`) und Spotify-Metadaten (`spsearch`) liefern Treffer.

## Befehle

Aus dem Repo-Verzeichnis (`cd "/opt/docker/zd-c bot"`):

- Build: `pnpm build`
- Typprüfung: `pnpm typecheck`
- Neue Datenbank-Migration nach Schema-Änderung in `packages/db/src/schema.ts`: `pnpm db:generate` (legt eine Datei unter `packages/db/drizzle/` an, mit committen)
- Start des Stacks: `docker compose up -d --build` (braucht eine `.env` aus `.env.example`)
- Logs: `docker compose logs -f bot` bzw. `dashboard`
- Stopp: `docker compose down` (ohne `-v`, sonst gehen die Datenbank-Volumes verloren)

## Anforderungen

Wünsche des Auftraggebers vom 2026-12-19:

- **Music Player:** Play/Stop, Spotify/YouTube, Playlists, Queue, Share.
- **Ticket Bot:** Ticket erstellen, Tickets verwalten, Support-Gruppen und Ähnliches.
- **Minispiele:** Casino (Blackjack, Roulette), Banking-System.
- **Management:** Auto-Rollen; Auto-Mod mit Join/Leave-Audit, Mitglieder und Moderation, Erkennung von Avatar- und Namensänderungen und Ähnlichem.
- **Log:** Audit-Log für wirklich alles.
- **Dashboard:** Alles muss über ein Web-Dashboard verwaltbar sein, und alles, was dort geht, auch per Slash-Command (Dashboard-Parität, siehe Fallstricke).
- **Mitglieder-Seite im Dashboard (2026-12-19, Mockup liegt vor):** Liste aller Mitglieder mit Suche. Rollenverwaltung pro Mitglied: Rollen geben und entziehen; der Bot vergibt nur Rollen unterhalb seiner eigenen in der Hierarchie. Moderation: Warnen, Timeout (Dauer 10 Min, 1 Std, 1 Tag oder 7 Tage), Kick, Bann, Aufheben, jeweils mit Grund; Kick und Bann mit Bestätigung. Verlauf der Maßnahmen. Jede Maßnahme im Audit-Log. Dieselben Aktionen per Befehl (`/mitglied`, `/mod`).
- **Eigenständigkeit:** Der Bot ist 100 % eigenständig, ohne Anbindung an andere Projekte.
- Start: zuerst die Dokumentation schreiben.

### Entschieden (2026-12-19)

- Mehrere Server: alles pro `guild_id`, Einstellungen je Server im Dashboard und per Befehl.
- Musik „Share“: beides. Playlist mit anderen Nutzern teilen (Share-Code/Link oder Freigabe an Nutzer/Server) und „Now Playing“-Karte im Kanal posten.
- Währung „ZD-Coins“, Startguthaben 50000 (Standardwert pro Server, im Dashboard änderbar).
- Sprache: Deutsch und Englisch. Pro Server einstellbar, pro Nutzer optional. Dashboard zweisprachig.
- HTTPS ist Pflicht (2026-12-19): Der Benutzer erreicht das Dashboard nur über HTTPS. Die Adresse steht in der `.env` als `PUBLIC_URL` (Pflicht, `https://…`). Der Stack enthält keinen Proxy und kein TLS; der Betreiber setzt einen eigenen Proxy mit Zertifikat davor. `TRUST_PROXY=true` (Vorgabe). Cookies immer `Secure`, `HttpOnly`, `SameSite=Lax`. Redirect-URL `<PUBLIC_URL>/auth/callback`, im Developer Portal vom Benutzer eingetragen. Direkter Zugriff per `http://ip:port` wird nicht unterstützt.
- Dashboard-Parität per Slash-Commands (2026-12-19): Alles, was das Dashboard kann, geht auch per Slash-Command. Die frühere Ausnahme „komplexe Bearbeitung bleibt Dashboard-only“ entfällt; es gibt keine Dashboard-only-Funktionen mehr. Befehle für Verwaltung und Moderation nur für Rolle „zd-c bot verwaltung“ und Server-Eigentümer, Prüfung im Bot. Jede Aktion mit Audit-Quelle `command` oder `dashboard`. Nutzerdaten-Löschung per Befehl mit Bestätigungsschritt, nur Verwaltungsrolle (CONCEPT.md, Abschnitt 9).
- Musikquellen: YouTube und Spotify. Spotify nur als Metadaten, Wiedergabe über YouTube. Risiko bleibt als Hinweis.
- Dashboard-Live-Aktionen: interne HTTP-API des Bots (`BOT_INTERNAL_SECRET`, nur Docker-Netz). LISTEN/NOTIFY verworfen. Live-Anzeigen per SSE oder WebSocket.
- Aufbewahrung: kein automatisches Löschen, nur manuell, im Dashboard oder per Befehl.
- Dashboard-Login per Discord OAuth2. Zugriff nur für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf dem jeweiligen Server, Server-Eigentümer immer. Rollen-ID pro Server gespeichert, neu zuweisbar. Ersetzt die Regel „Server verwalten oder konfigurierte Rolle“.
- Löschwünsche über die feste Ticket-Kategorie „Datenschutz“. Der Admin bearbeitet sie im Dashboard unter „Nutzerdaten“ oder per `/nutzerdaten`. Der Slash-Command `/datenschutz` entfällt.
- Rolle „zd-c bot verwaltung“: Der Bot legt sie automatisch an, sobald er zu einem Server hinzugefügt wird (braucht „Rollen verwalten“).
- Redirect (2026-12-19): immer `<PUBLIC_URL>/auth/callback`, vom Benutzer im Developer Portal eingetragen. Nicht aus der Anfrage gebildet.
- Frontend und ORM auf Empfehlung festgelegt: React + Vite + TypeScript, Fastify, Drizzle. Der Auftraggeber hat die Wahl der Technik freigegeben.
- Bedienwege `/einstellungen` (2026-12-19): zwei gleichwertige Wege. Direkt per `kategorie`, `option` (Autocomplete), `wert` (optional) oder ohne Angaben als Embed-Panel mit Buttons und Auswahlmenüs. Beide rufen dieselbe Aktion auf, mit Audit-Quelle `command` und denselben Rechten. Kategorie und Option sind Optionen, keine Unterbefehle (TECHNICAL.md, Abschnitte 5.2 und 6.3; CONCEPT.md, Abschnitt 9).
- Aufteilung `/einstellungen` und Bereichsbefehle (2026-12-19): `/einstellungen` für alle Schalter und Standardwerte. `/automod`, `/autorollen` und `/log` für Regeln, Strafen-Stufen, Listen und Aktionen.
- Kategorie `sprache` (2026-12-19): eigene Kategorie von `/einstellungen`, nicht mehr unter `allgemein`. Kategorien einheitlich: `allgemein`, `sprache`, `musik`, `tickets`, `casino`, `automod`, `autorollen`, `logs`.
- Strafen-Stufen des Auto-Mods (2026-12-19): Verwarnung, Timeout, Kick, Bann gehören zu den Regeln und werden über `/automod` (und im Dashboard bei Auto-Mod) angelegt und geändert. `/einstellungen kategorie:automod` hält nur Schalter und Standardwerte.
- Kategorie `anzeigen` entfällt (2026-12-19): Der Überblick kommt vom Embed-Panel (`/einstellungen` ohne Angaben) und von `/einstellungen kategorie:<…> option:<…>` ohne `wert`.

## Offene Punkte

Für den Auftraggeber:

1. Intents **Server Members** und **Message Content** im Developer Portal aktivieren.
2. `DEV_GUILD_ID` (Server-ID) für sofort sichtbare Befehle eintragen.
3. `CLIENT_SECRET` und `PUBLIC_URL` (https) für das Dashboard eintragen.
4. Sollen Moderations-Befehle für alle sichtbar bleiben (Rechte werden im Bot geprüft) oder per `default_member_permissions` auf „Server verwalten“ eingeschränkt werden?
5. Adresse des yt-cipher-Servers für `YT_CIPHER_TOKEN` (falls genutzt).
6. YouTube-Wiedergabe kann von YouTube blockiert werden. Das Risiko bleibt.
