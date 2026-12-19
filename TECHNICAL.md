# zd-c bot – Technische Sicht

Das *Wie*: Aufbau, Daten und Betrieb. Das *Was* steht in [CONCEPT.md](CONCEPT.md).

Stand: Entwurf. Noch kein Code. Versionen und Plugins werden beim Aufsetzen geprüft und hier nicht festgeschrieben.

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

Monorepo mit pnpm-Workspaces. Geplanter Aufbau:

```
zd-c-bot/
├── docker-compose.yml, .env.example
├── AGENTS.md, CLAUDE.md, CONCEPT.md, README.md, TECHNICAL.md
├── pnpm-workspace.yaml, package.json, tsconfig.base.json
├── apps/
│   ├── bot/                 # Discord-Prozess: Befehle, Ereignisse, Musik-Steuerung, Casino, Tickets, Auto-Mod
│   └── dashboard/           # API (Fastify) und Weboberfläche (React/Vite)
└── packages/
    ├── shared/              # Typen, Rechte-Definitionen, gemeinsame Validierung, Einstellungsschicht (Abschnitt 5.2)
    └── db/                  # Schema, Migrationen, Datenbankzugriff
```

Regeln:

- `apps/bot` und `apps/dashboard` greifen nicht direkt aufeinander zu, sondern über `packages/shared` (Typen) und `packages/db` (Daten).
- Die Bank-Logik liegt in `apps/bot` und nur dort. Das Dashboard schreibt Bank-Änderungen ausschließlich über eine Ledger-Buchung (Abschnitt 4.3).

## 3. Deployment

Docker Compose mit vier Diensten:

| Dienst | Aufgabe | Port nach außen |
|---|---|---|
| `bot` | Discord-Prozess (discord.js, Shoukaku) | keiner |
| `dashboard` | API und Weboberfläche | `DASHBOARD_PORT` aus der `.env` (frei wählbar, Vorgabe siehe `.env.example`) |
| `lavalink` | Audio-Server mit Plugins | keiner (nur internes Netz). Platzhalter für Port 2333 |
| `db` | PostgreSQL, immer Teil des Compose-Stacks | keiner |

- **Netzwerk:** Ein internes Netz für alle vier Dienste. Nur `dashboard` veröffentlicht einen Port nach außen, und zwar `DASHBOARD_PORT`. Der Stack enthält keinen Reverse-Proxy.
- **Datenbank:** PostgreSQL läuft immer als Container `db` im Compose-Stack. Eine externe Datenbank ist nicht vorgesehen. Die Verbindungs-URL setzt `docker-compose.yml` aus `POSTGRES_USER`, `POSTGRES_PASSWORD` und `POSTGRES_DB` selbst zusammen, der Benutzer trägt sie nicht ein.
- **Volumes:** Ein Volume für PostgreSQL-Daten. Lavalink-Plugins liegen im Image oder in einem Volume (noch zu entscheiden).
- **Konfiguration:** Ausschließlich über `.env` (Abschnitt 7). Die echte `.env` liegt nicht im Repo.
- **Ports und Adresse (entschieden, 2026-12-19):** Keine Adresse steht im Code oder in der Konfiguration fest. Der Benutzer wählt den Port in `.env` (`DASHBOARD_PORT`). Das Dashboard ist nur über HTTPS erreichbar. Die Adresse trägt der Benutzer als `PUBLIC_URL` in der `.env` ein (Pflicht, muss mit `https://` beginnen, z. B. `https://bot.example.de`). Startet das Dashboard ohne gültige `PUBLIC_URL`, bricht es mit einer klaren Fehlermeldung im Log ab.
- **Redirect-URL:** Immer `<PUBLIC_URL>/auth/callback`. Sie wird nicht aus dem Host-Header der Anfrage gebildet. Der Betreiber trägt sie im Developer Portal ein (README).
- **Reverse-Proxy (Sache des Betreibers):** Das Dashboard stellt nur HTTP auf `DASHBOARD_PORT` bereit: kein TLS, keine Zertifikatsverwaltung, nichts Proxy-Bezogenes in `docker-compose.yml`. Der Betreiber greift den Port mit seinem eigenen Proxy mit Zertifikat ab (z. B. Nginx Proxy Manager in einem eigenen Docker), der `PUBLIC_URL` bedient. Dafür ist `TRUST_PROXY=true` die erwartete Einstellung (Vorgabe in `.env.example`). Erst dann wertet das Dashboard `X-Forwarded-Proto` und `X-Forwarded-Host` aus.
- **Cookies:** Sitzungs-Cookies sind immer `Secure`, `HttpOnly` und `SameSite=Lax`.
- **Kein direkter HTTP-Zugang:** Der Zugriff per `http://<ip>:<port>` wird nicht unterstützt. Er dient nur dem Aufsetzen im internen Netz und erlaubt keinen Login.
- **Start:** Die Datenbank-Migrationen laufen vor dem Start von `bot` und `dashboard`. Der Befehl wird beim Aufsetzen festgelegt.

## 4. Datenmodell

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

### 4.6 Ereignisse der Mitglieder

- `member_events(id, guild_id, user_id, type[join|leave|kick|ban|timeout|role_change|nick_change|avatar_change|username_change], old_value jsonb, new_value jsonb, actor_user_id nullable, created_at)`

`actor_user_id` ist nur gesetzt, wenn der Discord-Audit-Log die Ausführenden liefert (Berechtigung „Audit-Log anzeigen“).

### 4.7 Audit-Log

- `audit_log(id, guild_id, created_at, actor_type[user|bot|dashboard|system], actor_id nullable, source[dashboard|command] nullable, event_type, target_type, target_id, payload jsonb)`

`source` ist bei Einstellungsänderungen gesetzt: `dashboard` oder `command` (Slash-Command, Abschnitt 5.2). Bei anderen Einträgen bleibt es leer.

`payload` ist JSONB. Die Ereignistypen werden in einem Verzeichnis im Code geführt. Es gibt keine automatische Löschung; Einträge werden nur manuell im Dashboard gelöscht (CONCEPT.md, Abschnitt 11).

### 4.8 Dashboard-Zugang

- Die ID der Rolle „zd-c bot verwaltung“ steht pro Server in `guild_settings` unter dem Schlüssel `dashboard_role_id` (Discord-ID als `text`). Der Name ist der Standard; geprüft wird über die ID.
- Der Server-Eigentümer hat immer Zugang. Das ergibt sich aus den Discord-Daten und wird nicht gespeichert.
- Der Bot legt die Rolle beim Beitritt an, falls sie fehlt (entschieden, 2026-12-19; braucht „Rollen verwalten“). Neu zuweisbar im Dashboard oder per Befehl `/einstellungen allgemein` (Abschnitt 5.2).
- Die frühere Tabelle `dashboard_roles` entfällt. Feinere Rechte pro Modul sind eine spätere Option und noch nicht modelliert.

## 5. Kommunikation Bot und Dashboard

Das Dashboard schickt Live-Aktionen (Track überspringen, Ticket schließen, Einstellungen anwenden) an den Bot-Prozess über die **interne HTTP-API des Bots**. Entschieden am 2026-12-19 (CONCEPT.md, Abschnitt 12).

- Der Bot öffnet einen HTTP-Port nur im Docker-Netz. Der Port wird nicht veröffentlicht.
- Jede Anfrage trägt das gemeinsame Geheimnis `BOT_INTERNAL_SECRET`.
- Die Antwort kommt direkt zurück: Erfolg oder Fehler sind sofort sichtbar.
- Begründung: kein Umweg über die Datenbank und einfach zu testen.

**Verworfen: PostgreSQL LISTEN/NOTIFY.** Es liefert keine Antwort zurück, und Nachrichten gehen verloren, wenn der Bot neu startet.

**Live-Anzeigen** (Queue, Player-Status): Das Dashboard bekommt Änderungen per Server-Sent Events oder WebSocket im Browser (Wahl beim Aufsetzen). Den Zustand holt das Dashboard per HTTP vom Bot.

Für Nachrichten an den Bot gilt: nur Aktionen, die über `packages/shared` definiert sind, und jeweils mit Prüfung der Rechte des angemeldeten Dashboard-Benutzers.

### 5.2 Einstellungen über Dashboard und Slash-Commands (entschieden, 2026-12-19)

Alles, was im Dashboard einstellbar ist, ist auch per Slash-Command einstellbar (CONCEPT.md, Abschnitt 9). Beide Wege müssen identisch arbeiten.

- **Gemeinsame Einstellungsschicht in `packages/shared`:** Pro Modul ein Schema (Feldnamen, Typen, Grenzen, Standardwerte), validiert, von `apps/bot` und `apps/dashboard` genutzt. Dashboard-Formulare und Befehlsoptionen leiten sich aus demselben Schema ab. Geschrieben wird über eine gemeinsame Funktion, die `guild_settings` aktualisiert.
- **Regel:** Jede Einstellung wird nur über die gemeinsame Einstellungsschicht geändert, nie getrennt in Bot und Dashboard (AGENTS.md, „Fallstricke“).
- **Slash-Command-Struktur:** Ordner `apps/bot/src/commands/einstellungen/`, je Modul eine Untergruppe (`allgemein`, `musik`, `tickets`, `casino`, `automod`, `autorollen`, `logs`) plus `anzeigen`. Befehlsnamen deutsch mit englischer Lokalisierung (Discord Command-Localization), Texte aus den Sprachdateien.
- **Rechte:** Die Prüfung im Bot lässt nur Mitglieder mit der gespeicherten Rollen-ID (`dashboard_role_id`) und den Server-Eigentümer zu. Zusätzlich setzt der Bot „Server verwalten“ als Standard-Berechtigung der Befehle (`default_member_permissions`). Das steuert nur die Sichtbarkeit in Discord.
- **Audit:** Jede Änderung schreibt einen Eintrag in `audit_log` mit `source` = `command` oder `dashboard`.
- **Nur Dashboard:** Lange Listen, Auswertungen, Nutzerdaten (Löschwünsche) und Löschen von Logs. Kein Befehl dafür.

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
- Mitglieder moderieren (Timeout, Kick, Ban)
- Audit-Log anzeigen (Join/Leave-Audit, Ausführende)
- Sprachkanäle verbinden und sprechen (Musik)

### 6.3 Slash-Commands

- Registrierung global oder pro Server (Entwicklung: pro Server, damit Änderungen sofort sichtbar sind). Details in AGENTS.md, „Fallstricke“.
- Konfigurationsbefehle `/einstellungen …` (Abschnitt 5.2) mit Rechteprüfung im Bot.

## 7. Umgebungsvariablen

Werte stehen nie im Repo. Vorlage: `.env.example` mit ausschließlich Platzhaltern.

| Variable | Zweck |
|---|---|
| `DISCORD_TOKEN` | Bot-Token |
| `CLIENT_ID` | Anwendungs-ID des Bots |
| `CLIENT_SECRET` | OAuth2-Client-Secret für das Dashboard |
| `POSTGRES_USER` | Benutzer der Datenbank im Container `db` |
| `POSTGRES_PASSWORD` | Passwort der Datenbank im Container `db` |
| `POSTGRES_DB` | Name der Datenbank im Container `db` |
| `LAVALINK_HOST` | Host des Lavalink-Servers (im Compose-Netz) |
| `LAVALINK_PORT` | Port des Lavalink-Servers |
| `LAVALINK_PASSWORD` | Passwort für Lavalink |
| `SPOTIFY_CLIENT_ID` | Für die Metadatenauflösung |
| `SPOTIFY_CLIENT_SECRET` | Für die Metadatenauflösung |
| `DASHBOARD_PORT` | Port, auf dem das Dashboard erreichbar ist (frei wählbar) |
| `PUBLIC_URL` | Pflicht. Die HTTPS-Adresse des Dashboards (z. B. `https://bot.example.de`), beginnt mit `https://`. Fehlt sie oder beginnt sie anders, startet das Dashboard nicht. Basis der Redirect-URL `<PUBLIC_URL>/auth/callback` |
| `TRUST_PROXY` | `true` oder `false`, Vorgabe `true` in `.env.example`. `true`, wenn der eigene Reverse-Proxy davor steht. Erst dann werden `X-Forwarded-Proto` und `X-Forwarded-Host` ausgewertet |
| `SESSION_SECRET` | Signatur der Dashboard-Sitzungen |
| `BOT_INTERNAL_SECRET` | Geheimnis für die interne Bot-API (Abschnitt 5) |

## 8. Tests

**Geplant, nicht umgesetzt.**

- Vorschlag: Vitest für Unit-Tests.
- Integrationstests gegen eine PostgreSQL-Instanz (Wegwerf-Container).
- Bank-Ledger-Tests: Saldo-Prüfung, Idempotenz bei doppeltem Schlüssel, Rollback bei Fehler mitten in der Transaktion, parallele Buchungen auf dasselbe Konto.
- Zufallstests für Casino: Verteilung der Ergebnisse gegen die festgelegte Quote, nicht gegen eine Einzelrunde.
- Geplante Testbefehle: siehe AGENTS.md, Abschnitt „Testen“.
