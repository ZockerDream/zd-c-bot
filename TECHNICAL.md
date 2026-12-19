# zd-c bot – Technische Sicht

Das *Wie*: Aufbau, Daten und Betrieb. Das *Was* steht in [CONCEPT.md](CONCEPT.md).

Stand: Grundgerüst gebaut. Vorhanden sind das pnpm-Monorepo, Dockerfile und Compose-Stack mit vier Diensten, die Datenbank-Migrationen (`guilds`, `guild_settings`, `audit_log`), der Bot mit `/ping` und der automatisch angelegten Verwaltungsrolle, und ein Dashboard mit Health-Endpunkten und Platzhalterseite. Noch nicht gebaut sind Module, Dashboard-Anmeldung, Aktionsschicht (Abschnitt 5.2), Musik, Tickets, Casino, Bank und Auto-Mod. Versionen stehen in den `package.json`-Dateien und in `docker-compose.yml`; hier werden keine festgeschrieben. Die Lavalink-Plugins sind noch nicht eingetragen.

## 1. Stack

| Schicht | Wahl | Anmerkung |
|---|---|---|
| Laufzeit | Node.js, aktuelle LTS | Festgelegt. Nicht Bun, wegen Voice |
| Sprache | TypeScript | Festgelegt |
| Discord | discord.js v14 | Festgelegt. Nur Slash-Commands |
| Musik | Lavalink (separater Prozess) mit Shoukaku als Client | Festgelegt. Spotify nur als Metadatenquelle, Suche auf YouTube. Lavalink-Plugins (z. B. LavaSrc für Spotify-Metadaten, ein eigenes Quellen-Plugin für YouTube) beim Aufsetzen prüfen |
| Datenbank | PostgreSQL | Festgelegt. Siehe CONCEPT.md, Abschnitt 2 |
| ORM / Schema-Werkzeug | Drizzle | Auf Empfehlung festgelegt. Der Auftraggeber hat die Wahl der Technik freigegeben |
| API des Dashboards | Fastify | Auf Empfehlung festgelegt |
| Oberfläche | React mit Vite und TypeScript | Auf Empfehlung festgelegt |
| Tests | Vorschlag: Vitest | Siehe Abschnitt 8 |
| Betrieb | Docker Compose | Festgelegt. Siehe Abschnitt 3 |

**Oberfläche, API und ORM (auf Empfehlung festgelegt, 2026-12-19):** Oberfläche React mit Vite und TypeScript, API Fastify, ORM Drizzle. React hat die größte Auswahl an fertigen Bausteinen für Admin-Oberflächen (Tabellen, Filter, Formulare), und Vite liefert die Oberfläche schnell als statische Dateien aus. Fastify ist schnell, bringt Schema-Validierung mit und passt zu TypeScript auf Node.js. Drizzle ist SQL-nah und typsicher, Schema und Migrationen liegen im Code, ohne große Laufzeitschicht. Alternativen: Next.js (Oberfläche und API in einem Projekt) und Prisma (mehr Abstraktion, eigener Generierungsschritt).

## 2. Repository-Struktur

Monorepo mit pnpm-Workspaces (`pnpm-workspace.yaml`: `apps/*`, `packages/*`). Paketnamen: `@zdc/bot`, `@zdc/dashboard`, `@zdc/shared`, `@zdc/db`. Die Angaben in `allowBuilds` erlauben das Build-Skript von esbuild. Aktueller Aufbau:

```
zd-c-bot/
├── docker-compose.yml, Dockerfile, .dockerignore, .env.example
├── lavalink/application.yml     # Lavalink-Konfiguration, in den Container gemountet
├── AGENTS.md, CLAUDE.md, CONCEPT.md, README.md, TECHNICAL.md
├── pnpm-workspace.yaml, pnpm-lock.yaml, package.json, tsconfig.base.json
├── apps/
│   ├── bot/src/
│   │   ├── index.ts             # Start: Migrationen, Discord-Client, Intents, Slash-Registrierung, Events
│   │   ├── guild-setup.ts       # Server in `guilds` eintragen, Verwaltungsrolle anlegen oder verknüpfen
│   │   ├── internal-api.ts      # Interne HTTP-API (Port 3001, nur Docker-Netz)
│   │   └── commands/            # index.ts (Befehlsliste), ping.ts (/ping)
│   └── dashboard/
│       ├── src/
│       │   ├── index.ts         # Fastify: /api/health, /api/bot/health, statische Auslieferung
│       │   └── config.ts        # Umgebungsvariablen, Prüfung von PUBLIC_URL (https://)
│       └── web/                 # React-Oberfläche (Vite), Platzhalterseite in web/src/main.tsx
│                                # Build-Ausgabe: apps/dashboard/web-dist (nicht im Repo)
└── packages/
    ├── shared/src/
    │   ├── actions/              # (geplant) Aktionen und Aktions-Register, Abschnitt 5.2
    │   ├── env.ts               # requireEnv, optionalEnv, databaseUrl (baut die URL aus POSTGRES_*)
    │   └── constants.ts         # Name der Verwaltungsrolle, Schlüssel dashboard_role_id, Header der internen API
    └── db/
        ├── src/schema.ts        # Tabellendefinitionen (Drizzle)
        ├── src/index.ts         # createDb, runMigrations (mit Advisory-Lock)
        ├── drizzle/             # generierte SQL-Migrationen und Snapshots
        └── drizzle.config.ts    # Konfiguration für drizzle-kit (pnpm db:generate)
```

Die Aktionsschicht mit Aktions-Register (Abschnitt 5.2) und die übrigen Module in `packages/shared` fehlen noch.

Regeln:

- `apps/bot` und `apps/dashboard` greifen nicht direkt aufeinander zu, sondern über `packages/shared` (Typen) und `packages/db` (Daten).
- Die Bank-Ausführung liegt in `apps/bot` und nur dort. Die Bank-Aktion ist in `packages/shared` definiert (Name, Schema, Rechte, Audit). Das Dashboard löst Bank-Änderungen über die interne API aus und bucht ausschließlich über eine Ledger-Buchung (Abschnitte 4.4 und 5).

## 3. Deployment

Docker Compose mit vier Diensten:

| Dienst | Aufgabe | Port nach außen |
|---|---|---|
| `bot` | Discord-Prozess (discord.js, Shoukaku) | keiner |
| `dashboard` | API und Weboberfläche | `DASHBOARD_PORT` aus der `.env` (frei wählbar, Vorgabe siehe `.env.example`) |
| `lavalink` | Audio-Server (Image `ghcr.io/lavalink-devs/lavalink:4`), Plugins noch nicht eingetragen | keiner (nur internes Netz, Port 2333) |
| `db` | PostgreSQL, immer Teil des Compose-Stacks | keiner |

- **Netzwerk:** Ein internes Netz für alle vier Dienste. Nur `dashboard` veröffentlicht einen Port nach außen, und zwar `DASHBOARD_PORT`. Der Stack enthält keinen Reverse-Proxy.
- **Datenbank:** PostgreSQL läuft immer als Container `db` im Compose-Stack. Eine externe Datenbank ist nicht vorgesehen. Die Verbindungs-URL setzt `docker-compose.yml` aus `POSTGRES_USER`, `POSTGRES_PASSWORD` und `POSTGRES_DB` selbst zusammen, der Benutzer trägt sie nicht ein.
- **Images:** Ein gemeinsames `Dockerfile` (Basis `node:22-alpine`) mit den Zielen `bot` und `dashboard`. Der Build läuft mit `pnpm install --frozen-lockfile` und `pnpm -r build`. Das Laufzeit-Image enthält das gesamte Repo mit allen Abhängigkeiten (noch nicht gekürzt). Die Prozesse laufen als Benutzer `node`. Die Datenbank läuft mit `postgres:17-alpine`.
- **Volumes:** `db-data` für PostgreSQL-Daten. `lavalink-plugins` für `/opt/Lavalink/plugins`. `lavalink/application.yml` wird schreibgeschützt eingebunden.
- **Datenbank-URL:** Die Verbindung baut `databaseUrl()` aus `POSTGRES_USER`, `POSTGRES_PASSWORD` und `POSTGRES_DB` mit dem Host `POSTGRES_HOST` (Vorgabe `db`, von Compose für Bot und Dashboard gesetzt). Der Port ist fest 5432.
- **Lavalink-Verbindung:** Compose setzt `LAVALINK_HOST=lavalink` und `LAVALINK_PORT=2333` für den Dienst `bot` fest. Die Werte aus `.env` gelten dort nicht.
- **Konfiguration:** Ausschließlich über `.env` (Abschnitt 7). Die echte `.env` liegt nicht im Repo.
- **Ports und Adresse (entschieden, 2026-12-19):** Keine Adresse steht im Code oder in der Konfiguration fest. Der Benutzer wählt den Port in `.env` (`DASHBOARD_PORT`). Das Dashboard ist nur über HTTPS erreichbar. Die Adresse trägt der Benutzer als `PUBLIC_URL` in der `.env` ein (Pflicht, muss mit `https://` beginnen, z. B. `https://bot.example.de`). Startet das Dashboard ohne gültige `PUBLIC_URL`, bricht es mit einer klaren Fehlermeldung im Log ab.
- **Redirect-URL:** Immer `<PUBLIC_URL>/auth/callback`. Sie wird nicht aus dem Host-Header der Anfrage gebildet. Der Betreiber trägt sie im Developer Portal ein (README).
- **Reverse-Proxy (Sache des Betreibers):** Das Dashboard stellt nur HTTP auf `DASHBOARD_PORT` bereit: kein TLS, keine Zertifikatsverwaltung, nichts Proxy-Bezogenes in `docker-compose.yml`. Der Betreiber greift den Port mit seinem eigenen Proxy mit Zertifikat ab (z. B. Nginx Proxy Manager in einem eigenen Docker), der `PUBLIC_URL` bedient. Dafür ist `TRUST_PROXY=true` die erwartete Einstellung (Vorgabe in `.env.example`). Erst dann wertet das Dashboard `X-Forwarded-Proto` und `X-Forwarded-Host` aus.
- **Cookies:** Sitzungs-Cookies sind immer `Secure`, `HttpOnly` und `SameSite=Lax`.
- **Kein direkter HTTP-Zugang:** Der Zugriff per `http://<ip>:<port>` wird nicht unterstützt. Er dient nur dem Aufsetzen im internen Netz und erlaubt keinen Login.
- **Migrationen:** Kein eigener Migrationsdienst, es bleiben vier Dienste. Bot und Dashboard rufen beim Start `runMigrations()` aus `packages/db` auf. Die Funktion wartet bis zu 30 Sekunden auf die Datenbank und hält während der Migration einen Advisory-Lock (ID 7300001), damit nur ein Prozess gleichzeitig migriert. Die Migrationen liegen in `packages/db/drizzle/` und werden mit Drizzle erzeugt (`pnpm db:generate`).
- **Start-Reihenfolge:** `bot` und `dashboard` warten per `depends_on` auf den gesunden Dienst `db`.

## 4. Datenmodell

**Stand:** Umgesetzt sind bisher `guilds`, `guild_settings` und `audit_log` (Migration `0000_same_pet_avengers.sql`, Schema in `packages/db/src/schema.ts`). Alle weiteren Tabellen unten sind Zielbild und folgen mit ihren Modulen.

Konventionen:

- Jede Tabelle hat `guild_id` (Discord-ID des Servers). Ausnahmen müssen hier ausdrücklich begründet werden.
- Discord-IDs werden als `text` oder `bigint` gespeichert, nie als `number` in JavaScript. Siehe AGENTS.md, „Fallstricke“.
- Zeitstempel als `timestamptz`.
- Geld und Saldi als ganze Zahlen (`bigint`), keine Gleitkommazahlen.
- Löschung und Aufbewahrung gemäß CONCEPT.md, Abschnitt 11.

### 4.1 Server und Einstellungen

- `guilds(guild_id, name, joined_at, left_at)`
- `guild_settings(guild_id, key, value jsonb, updated_at, updated_by)`

### 4.2 Musik

- `music_playlists(id, guild_id, owner_user_id nullable, scope[user|guild], name, created_at)`
- `music_playlist_tracks(playlist_id, position, source[youtube|spotify|other], source_ref, title, artist, duration_ms)`

`owner_user_id` ist leer, wenn die Playlist dem Server gehört. Die Queue liegt nicht in der Datenbank, sondern im Speicher des Bots und in Lavalink.

### 4.3 Tickets

- `ticket_categories(id, guild_id, name, panel_channel_id, support_role_id, system_kind nullable[privacy])`

Die Kategorie mit `system_kind = privacy` heißt „Datenschutz“. Sie ist Standard und auf jedem Server vorhanden. Löschwünsche laufen über sie (CONCEPT.md, Abschnitt 11).
- `tickets(id, guild_id, category_id, channel_id, opener_user_id, assignee_user_id nullable, priority[low|normal|high], status[open|closed], created_at, closed_at)`
- `ticket_messages(id, ticket_id, guild_id, author_user_id, content, created_at)`
- `ticket_transcripts(ticket_id, guild_id, created_at, content jsonb)`

### 4.4 Bank und Spiele

- `bank_accounts(guild_id, user_id, balance bigint, updated_at, primary key (guild_id, user_id))`
- `bank_ledger(id, guild_id, account_user_id, delta bigint, balance_after bigint, reason, ref_id, idempotency_key unique, created_at)`
- `game_rounds(id, guild_id, user_id, game[blackjack|roulette], stake bigint, payout bigint, state jsonb, created_at, settled_at)`

Regeln für das Ledger:

- `bank_ledger` wird nur angehängt, nie geändert oder gelöscht. Einzige Ausnahme: Beim Löschwunsch (CONCEPT.md, Abschnitt 11) wird die Nutzer-ID in `bank_ledger` und `bank_accounts` durch ein Pseudonym ersetzt. Beträge und `balance_after` bleiben unverändert, damit die Summen stimmen.
- `balance_after` wird in derselben Transaktion berechnet, in der die Zeile geschrieben wird. Das Konto wird dabei gesperrt (`SELECT ... FOR UPDATE`).
- `idempotency_key` ist eindeutig. Ein doppelter Befehl schlägt am Schlüssel fehl und bucht nicht erneut.
- Ein Saldo darf nicht negativ werden, außer es ist für eine Systembuchung ausdrücklich vorgesehen (Prüfung in der Datenbank per CHECK oder in der Transaktion).

### 4.5 Auto-Rollen und Auto-Mod

- `auto_roles(id, guild_id, trigger[join|reaction], role_id, message_id nullable, emoji nullable)`
- `automod_rules(id, guild_id, type[spam|links|words|mentions|raid], config jsonb, enabled)`
- `automod_actions(id, guild_id, rule_id, user_id, step[warn|timeout|kick|ban], reason, created_at)`
- Strafen-Stufen (Verwarnung, Timeout, Kick, Bann) je Regel liegen in `automod_rules.config` und werden über `/automod` bzw. das Dashboard (Auto-Mod) gesetzt. Schalter und Standardwerte des Auto-Mods (`/einstellungen kategorie:automod`) liegen in `guild_settings` (2026-12-19).

### 4.6 Ereignisse der Mitglieder

- `member_events(id, guild_id, user_id, type[join|leave|kick|ban|timeout|role_change|nick_change|avatar_change|username_change], old_value jsonb, new_value jsonb, actor_user_id nullable, created_at)`

`actor_user_id` ist nur gesetzt, wenn der Discord-Audit-Log die Ausführenden liefert (Berechtigung „Audit-Log anzeigen“).

### 4.7 Audit-Log

- `audit_log(id, guild_id, created_at, actor_type[user|bot|dashboard|system], actor_id nullable, source[dashboard|command] nullable, event_type, target_type, target_id, payload jsonb)`

`source` ist bei allen Aktionen gesetzt, die aus dem Dashboard oder per Slash-Command kommen: `dashboard` oder `command` (Abschnitt 5.2). Bei Einträgen ohne Aktion (z. B. Ereignisse des Bots) bleibt es leer.

`payload` ist JSONB. Die Ereignistypen werden in einem Verzeichnis im Code geführt. Es gibt keine automatische Löschung; Einträge werden nur manuell gelöscht, im Dashboard oder per Befehl `/log löschen` (CONCEPT.md, Abschnitt 11).

### 4.8 Dashboard-Zugang

- Die ID der Rolle „zd-c bot verwaltung“ steht pro Server in `guild_settings` unter dem Schlüssel `dashboard_role_id` (Discord-ID als `text`). Der Name ist der Standard; geprüft wird über die ID.
- Der Server-Eigentümer hat immer Zugang. Das ergibt sich aus den Discord-Daten und wird nicht gespeichert.
- Der Bot legt die Rolle beim Beitritt an, falls sie fehlt (entschieden, 2026-12-19; braucht „Rollen verwalten“). Beim Start prüft er alle vorhandenen Server genauso (`guild-setup.ts`). Ist die gespeicherte ID noch auf dem Server vorhanden, passiert nichts. Fehlt sie, sucht der Bot eine Rolle mit dem Standardnamen und verknüpft sie, sonst legt er eine neue an. Die ID steht dann in `guild_settings`, Schlüssel `dashboard_role_id`, `updated_by` = `system`. Dazu ein Eintrag in `audit_log` mit `actor_type` = `system` und Ereignis `dashboard_role.created` bzw. `dashboard_role.linked`.
- Neu zuweisbar im Dashboard oder per Befehl `/einstellungen kategorie:allgemein option:Verwaltungsrolle` (Abschnitt 5.2). Beides ist noch nicht gebaut.
- Die frühere Tabelle `dashboard_roles` entfällt. Feinere Rechte pro Modul sind eine spätere Option und noch nicht modelliert.

### 4.9 Moderationsmaßnahmen (Vorschlag)

- `moderation_actions(id, guild_id, target_user_id, actor_user_id, action[warn|timeout|kick|ban|unban], duration_seconds nullable, reason, source[dashboard|command], created_at)`

Begründung: Eine Warnung wirkt nicht in Discord und braucht deshalb eine eigene Speicherung. Der Verlauf je Mitglied (CONCEPT.md, Abschnitt 6.4) liest diese Tabelle. `automod_actions` ist dafür nicht geeignet, weil dort eine Regel als Bezug vorgesehen ist (`rule_id` ohne „nullable“). Jede Maßnahme schreibt zusätzlich einen Eintrag in `audit_log`. Discord-IDs als `text`.

## 5. Kommunikation Bot und Dashboard

Das Dashboard schickt Live-Aktionen (Track überspringen, Ticket schließen, Einstellungen anwenden) an den Bot-Prozess über die **interne HTTP-API des Bots**. Entschieden am 2026-12-19 (CONCEPT.md, Abschnitt 12).

- Der Bot öffnet einen HTTP-Port nur im Docker-Netz. Der Port wird nicht veröffentlicht. Port 3001, Bindung an `0.0.0.0` im Container (`apps/bot/src/internal-api.ts`).
- Jede Anfrage trägt das gemeinsame Geheimnis `BOT_INTERNAL_SECRET` im Header `x-internal-secret` (Konstante in `packages/shared`). Ohne oder mit falschem Wert antwortet der Bot mit 401.
- Umgesetzt ist bisher nur `GET /health` (Antwort: `ok` und `discordReady`). Das Dashboard ruft es unter `/api/bot/health` ab; die Adresse kommt aus `BOT_INTERNAL_URL` (Vorgabe `http://bot:3001`). Antwortet der Bot nicht innerhalb von 3 Sekunden, meldet das Dashboard `bot_unreachable`.
- Die Antwort kommt direkt zurück: Erfolg oder Fehler sind sofort sichtbar.
- Begründung: kein Umweg über die Datenbank und einfach zu testen.

**Verworfen: PostgreSQL LISTEN/NOTIFY.** Es liefert keine Antwort zurück, und Nachrichten gehen verloren, wenn der Bot neu startet.

**Live-Anzeigen** (Queue, Player-Status): Das Dashboard bekommt Änderungen per Server-Sent Events oder WebSocket im Browser (Wahl beim Aufsetzen). Den Zustand holt das Dashboard per HTTP vom Bot.

Für Nachrichten an den Bot gilt: nur Aktionen, die über `packages/shared` definiert sind, und jeweils mit Prüfung der Rechte des angemeldeten Dashboard-Benutzers.

### 5.2 Aktionen über Dashboard und Slash-Commands (entschieden, 2026-12-19)

Jede Funktion ist eine Aktion. Jede Aktion ist im Dashboard und als Slash-Command verfügbar (CONCEPT.md, Abschnitt 9). Beide Wege müssen identisch arbeiten.

- **Aktionsschicht in `packages/shared`:** Jede Aktion wird einmal definiert: Name, Eingabeschema, Rechteprüfung, Audit-Eintrag und Ergebnis. Das Eingabeschema ist validiert. Je Modul beschreibt es Feldnamen, Typen, Grenzen und Standardwerte; Dashboard-Formulare und Befehlsoptionen leiten sich daraus ab. Die Einstellungen sind Teil dieser Schicht. Ihre Schreibvorgänge laufen über eine gemeinsame Funktion, die `guild_settings` aktualisiert. Das Schema der Einstellungen je Kategorie liegt in `packages/shared`; daraus werden Dashboard-Formulare, Autocomplete und das Embed-Panel erzeugt. Kategorien (einheitlich überall): `allgemein`, `sprache`, `musik`, `tickets`, `casino`, `automod`, `autorollen`, `logs`.
- **Bedienwege `/einstellungen` (entschieden, 2026-12-19):** Zwei gleichwertige Aufrufer derselben Aktion. (1) Direkt: `kategorie` (feste Auswahl), `option` (Autocomplete, nur Optionen der Kategorie, höchstens 25 Vorschläge), `wert` (optional; ohne `wert` Anzeige des aktuellen Werts, mit `wert` Setzen mit Typ-Prüfung und Grenzen aus dem Schema; Ja/Nein als Boolean). (2) Ohne Angaben: Embed-Panel mit Kategorieauswahl (Select-Menü oder Buttons). Schalter als Buttons, Auswahlwerte als Select-Menüs, Text und Zahlen per Modal. Jede Änderung sofort speichern und das Embed aktualisieren. Antwort ephemeral. Ein Inaktivitäts-Timeout deaktiviert die Buttons. Beide Wege schreiben den Audit-Eintrag mit `source` = `command` und prüfen die Rechte im Bot.
- **Dünne Aufrufer:** Dashboard-Route und Slash-Command rufen dieselbe Aktion auf. Keine eigene Logik in einem der beiden Wege.
- **Ausführung:** Aktionen mit Wirkung auf Discord (z. B. Kick, Rollen, Musik) laufen im Bot. Das Dashboard ruft sie über die interne API auf (Abschnitt 5), die Slash-Commands direkt. Bank-Buchungen laufen nur im Bot (Abschnitt 2).
- **Aktions-Register (geplant):** Ein Register (Vorschlag: `packages/shared/src/actions/register.ts`) listet je Aktion die Dashboard-Route und den Slash-Command. Der Paritätstest (geplant) schlägt fehl, wenn eine Aktion eines von beiden nicht hat. Neue Funktionen ohne beide Wege gelten als nicht fertig.
- **Audit:** Jede Aktion schreibt einen Eintrag in `audit_log` mit `source` = `command` oder `dashboard` (Abschnitt 4.7).
- **Rechte:** Die Aktion prüft die Rechte, nicht die Oberfläche. Verwaltungsrolle über die gespeicherte ID (`dashboard_role_id`) oder Server-Eigentümer. `default_member_permissions` ist nur Sichtbarkeit. Nutzerdaten-Löschung per Befehl mit Bestätigungsschritt, nur Verwaltungsrolle (CONCEPT.md, Abschnitt 9).
- **Listen, Logs, Exporte, Eingaben:** seitenweise Antwort mit Embed und Blättern-Buttons, Exporte als ephemerer Dateianhang, lange Eingaben über Modals, riskante Aktionen mit Bestätigungs-Button. Grenzen von Discord: CONCEPT.md, Abschnitt 9.

## 6. Discord-Intents und Berechtigungen

### 6.1 Gateway-Intents

| Intent | Privilegiert | Wofür |
|---|---|---|
| Guilds | nein | Serverdaten, Kanäle, Rollen |
| GuildVoiceStates | nein | Sprachkanal für Musik |
| GuildMessages | nein | Auto-Mod, Ticket-Nachrichten |
| GuildMembers | ja | Beitritt, Austritt, Rollen, Auto-Rollen, Profiländerungen |
| MessageContent | ja | Auto-Mod (Wortfilter, Links), Transkripte |
| GuildModeration | nein | Bans, Timeouts |

Privilegierte Intents werden im Developer Portal aktiviert. Ab 100 Servern braucht der Bot die Discord-Verifizierung.

**Profiländerungen:** Avatar- und Namensänderungen kommen über `guildMemberUpdate` und `userUpdate`. Für `userUpdate` kann zusätzlich der Presence-Intent nötig sein. **Prüfen** beim Aufsetzen.

### 6.2 Bot-Berechtigungen (Discord)

Die Liste wird beim Aufsetzen festgelegt und nur so weit vergeben, wie Funktionen sie brauchen. Bekannt:

- Kanäle verwalten und Nachrichten senden (Tickets, Panels, Logs)
- Rollen verwalten (Auto-Rollen, Support-Gruppen); die Rolle des Bots muss in der Rollenhierarchie über den verwalteten Rollen stehen
- Mitglieder moderieren (Timeout), Mitglieder rauswerfen (Kick), Mitglieder bannen (Ban). Kick und Ban sind eigene Discord-Berechtigungen und in „Mitglieder moderieren“ nicht enthalten. Warnen braucht keine Discord-Berechtigung, nur Speicherung.
- Audit-Log anzeigen (Join/Leave-Audit, Ausführende)
- Sprachkanäle verbinden und sprechen (Musik)

### 6.3 Slash-Commands

- Registrierung: Ist `DEV_GUILD_ID` gesetzt, pro Server (sofort sichtbar), sonst global. Umgesetzt in `apps/bot/src/index.ts` bei `ClientReady`. Details in AGENTS.md, „Fallstricke“.
- Bisher nur `/ping` (antwortet ephemeral mit „Pong.“). Neue Befehle in `apps/bot/src/commands/index.ts` eintragen.
- Befehlsgruppen (entschieden, 2026-12-19, CONCEPT.md, Abschnitt 9): `/einstellungen`, `/musik`, `/ticket`, `/bank`, `/casino`, `/mitglied`, `/mod`, `/automod`, `/autorollen`, `/log`, `/nutzerdaten`. Je Gruppe ein Ordner unter `apps/bot/src/commands/`; die Befehle rufen nur die Aktionen auf (Abschnitt 5.2). Rechteprüfung im Bot. Noch nicht gebaut.
- `/einstellungen` ist ein flacher Befehl ohne Unterbefehle: Kategorie und Option sind Optionen (`kategorie`, `option`, `wert`), keine Untergruppen. Damit greifen die Discord-Grenzen für Untergruppen und Auswahllisten nicht. Der Befehl ohne Angaben öffnet das Embed-Panel (Abschnitt 5.2). Auswahl und Autocomplete kommen aus dem Einstellungsschema in `packages/shared`.
- Discord begrenzt Befehle auf höchstens 2 Ebenen unter dem Befehlsnamen (Gruppe → Untergruppe → Befehl), die Zahl der Optionen, die Zahl der Top-Level-Befehle und die Größe einer Antwort. Umgang damit: CONCEPT.md, Abschnitt 9.

## 7. Umgebungsvariablen

Werte stehen nie im Repo. Vorlage: `.env.example` mit ausschließlich Platzhaltern.

| Variable | Zweck |
|---|---|
| `DEV_GUILD_ID` | Optional. Server-ID für die Entwicklung: Befehle nur dort registrieren. Leer: global |
| `DISCORD_TOKEN` | Bot-Token |
| `CLIENT_ID` | Anwendungs-ID des Bots |
| `CLIENT_SECRET` | OAuth2-Client-Secret für das Dashboard (noch nicht genutzt) |
| `POSTGRES_USER` | Benutzer der Datenbank im Container `db` |
| `POSTGRES_PASSWORD` | Passwort der Datenbank im Container `db` |
| `POSTGRES_DB` | Name der Datenbank im Container `db` |
| `LAVALINK_HOST` | Host des Lavalink-Servers. In `.env.example` vorhanden, für `bot` aber von Compose auf `lavalink` festgesetzt (Abschnitt 3) |
| `LAVALINK_PORT` | Port des Lavalink-Servers. Wie `LAVALINK_HOST`, Compose setzt `2333` |
| `LAVALINK_PASSWORD` | Passwort für Lavalink. Pflicht in Compose, wird an den Container `lavalink` übergeben |
| `SPOTIFY_CLIENT_ID` | Für die Metadatenauflösung |
| `SPOTIFY_CLIENT_SECRET` | Für die Metadatenauflösung |
| `DASHBOARD_PORT` | Port, auf dem das Dashboard erreichbar ist (frei wählbar) |
| `PUBLIC_URL` | Pflicht. Die HTTPS-Adresse des Dashboards (z. B. `https://bot.example.de`), beginnt mit `https://`. Fehlt sie oder beginnt sie anders, startet das Dashboard nicht. Basis der Redirect-URL `<PUBLIC_URL>/auth/callback` |
| `TRUST_PROXY` | `true` oder `false`, Vorgabe `true` in `.env.example`. `true`, wenn der eigene Reverse-Proxy davor steht. Erst dann werden `X-Forwarded-Proto` und `X-Forwarded-Host` ausgewertet |
| `SESSION_SECRET` | Signatur der Dashboard-Sitzungen |
| `BOT_INTERNAL_SECRET` | Geheimnis für die interne Bot-API (Abschnitt 5) |

## 8. Tests

**Stand: Keine Tests vorhanden.** Die Prüfung besteht aus `pnpm build` und `pnpm typecheck`. Der Root-Befehl `pnpm test` läuft über alle Pakete, hat aber noch kein Testskript.

**Geplant, nicht umgesetzt.**

- Vorschlag: Vitest für Unit-Tests.
- Integrationstests gegen eine PostgreSQL-Instanz (Wegwerf-Container).
- Paritätstest (Aktions-Register): schlägt fehl, wenn eine Aktion keine Dashboard-Route oder keinen Slash-Command hat (Abschnitt 5.2).
- Bank-Ledger-Tests: Saldo-Prüfung, Idempotenz bei doppeltem Schlüssel, Rollback bei Fehler mitten in der Transaktion, parallele Buchungen auf dasselbe Konto.
- Zufallstests für Casino: Verteilung der Ergebnisse gegen die festgelegte Quote, nicht gegen eine Einzelrunde.
- Geplante Testbefehle: siehe AGENTS.md, Abschnitt „Testen“.
