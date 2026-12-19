# zd-c bot – Konzept

Das *Was*: Funktionen, Abläufe und Entscheidungen. Das *Wie* steht in [TECHNICAL.md](TECHNICAL.md).

Stand: Anforderungen vom 2026-12-19. Der Bot ist für alle Module gebaut (Status je Abschnitt: „Bot fertig, Dashboard offen“). Das Web-Dashboard ist noch nicht gebaut, bisher nur Platzhalter (was vorhanden ist: TECHNICAL.md, Abschnitte 2 und 8). Alles, was als „Vorschlag“ markiert ist, ist nicht entschieden.

## 1. Ziel

Ein eigenständiger Discord-Bot mit Musikwiedergabe im Sprachkanal, Ticketsystem, Minispielen mit virtueller Währung, Serververwaltung und Audit-Log. Alle Funktionen sind über ein Web-Dashboard verwaltbar. Der Bot ist nicht an andere Projekte angebunden.

## 2. Festgelegte Entscheidungen

Diese Entscheidungen stammen vom Auftraggeber (Stand 2026-12-19). Er kann ihnen widersprechen; dann wird der Abschnitt geändert und das Datum neu gesetzt.

- **Laufzeit:** Node.js (aktuelle LTS), nicht Bun. Grund: Sprachkanal-Anbindung (Voice).
- **Sprache:** TypeScript.
- **Bibliothek:** discord.js v14.
- **Befehle:** ausschließlich Slash-Commands.
- **Musik:** Lavalink als separater Audio-Server, Anbindung über Shoukaku. Spotify wird nicht gestreamt; nur die Metadaten (Titel, Interpret, Playlist) werden aufgelöst und auf YouTube gesucht. Plugin-Namen und Versionen werden beim Aufsetzen geprüft.
- **Datenbank:** PostgreSQL, nicht SQLite. Sie läuft immer als Container im Compose-Stack, eine externe Datenbank ist nicht vorgesehen. Dashboard, Bank (Transaktionen), Tickets und Audit-Log greifen gleichzeitig zu. Jede Tabelle enthält `guild_id`, damit der Bot mit einem oder mit vielen Servern läuft.
- **Repository:** Monorepo mit pnpm-Workspaces (Details in [TECHNICAL.md](TECHNICAL.md)).
- **Betrieb:** Docker Compose mit vier Diensten: `bot`, `dashboard`, `lavalink`, `db`.
- **Dashboard-Anmeldung:** Discord OAuth2 mit Client-Secret. Keine feste Adresse im Code: Der Benutzer wählt den Port (`DASHBOARD_PORT`). Das Dashboard ist nur über HTTPS erreichbar; die Adresse steht in `PUBLIC_URL` (Abschnitt 12). Die Redirect-URL ist `<PUBLIC_URL>/auth/callback`. Zugriff pro Server nur für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf diesem Server und für den Server-Eigentümer (Abschnitt 10).
- **Privilegierte Intents:** `GuildMembers` und `MessageContent` werden im Developer Portal aktiviert. Ab 100 Servern ist die Discord-Verifizierung nötig.

**Frontend und ORM (auf Empfehlung festgelegt, Auftraggeber hat die Wahl der Technik freigegeben):** React mit Vite und TypeScript als Oberfläche, Fastify als API, Drizzle als ORM. Details in [TECHNICAL.md](TECHNICAL.md), Abschnitt 1.

## 3. Musik

Status: Bot fertig, Dashboard offen.

| Funktion | Beschreibung |
|---|---|
| Wiedergabe | Abspielen per Suchbegriff oder Link (YouTube, Spotify-Link wird zu einer Suche aufgelöst). Play, Stop, Pause, Überspringen |
| Queue | Warteschlange pro Server: anzeigen, umsortieren, entfernen, leeren |
| Playlists | Pro Nutzer und pro Server. Anlegen, Titel hinzufügen und entfernen, Playlist in die Queue laden |
| Share | Playlist mit anderen Nutzern teilen (Share-Code/Link oder Freigabe an Nutzer/Server) und „Now Playing“-Karte im Kanal posten (Abschnitt 12) |
| Dashboard | Anzeige des aktuellen Titels und der Queue; Live-Aktionen (Überspringen, Stop) über die interne HTTP-API des Bots (Abschnitt 8) |

Risiko: YouTube-Wiedergabe durch Bots verstößt gegen die YouTube-Nutzungsbedingungen und kann jederzeit blockiert werden. Alternativen sind eigene Audiodateien oder Radio-Streams. Quellen sind YouTube und Spotify; Spotify nur als Metadatenquelle, die Wiedergabe läuft über YouTube (Abschnitt 12).

## 4. Tickets

Status: Bot fertig, Dashboard offen.

- **Panels:** Ein Panel steht in einem Kanal und zeigt Schaltflächen je Ticket-Kategorie (z. B. Support, Bewerbung).
- **Ticket erstellen:** Per Button öffnet der Bot einen privaten Kanal oder Thread für den Nutzer und die zuständige Support-Gruppe.
- **Support-Gruppen:** Eine Gruppe ist eine Rolle, die einer Kategorie zugeordnet ist. Mitglieder dieser Rolle sehen die Tickets der Kategorie.
- **Verwalten:** Ticket übernehmen, an ein Mitglied zuweisen, Priorität setzen (niedrig, normal, hoch), Status ändern.
- **Schließen:** Beim Schließen wird ein Transkript erstellt und gespeichert. Das Transkript ist personenbezogen (Abschnitt 11).
- **Rechte:** Wer ein Ticket sehen und bearbeiten darf, richtet sich nach der Support-Gruppe und den Rechten aus Abschnitt 10.

## 5. Casino und Bank

Status: Bot fertig, Dashboard offen.

**Wichtig:** Casino und Bank arbeiten ausschließlich mit virtueller Währung. Es gibt keinen Echtgeld-Einsatz, keine Auszahlung, keinen Tausch gegen echte Werte und keinen Kauf der Währung mit Echtgeld. Das ist eine Vorgabe aus dem deutschen Glücksspielrecht und gilt für jede Erweiterung.

| Funktion | Beschreibung |
|---|---|
| Blackjack | Einsatz, Karten, Hit/Stand/Double. Die Karten werden serverseitig mit einem kryptografischen Zufallsgenerator gezogen |
| Roulette | Setzen auf Zahlen und Chancen, Auszahlung nach festen Quoten. Zufall serverseitig |
| Konto | Jeder Nutzer pro Server hat ein Konto mit Saldo |
| Täglich | Tägliche Gutschrift, mit Cooldown |
| Überweisung | Zwischen zwei Konten desselben Servers, ganzzahliger Betrag, Bestätigung |
| Rangliste | Sortierung nach Saldo, pro Server |
| Limits | Maximaler Einsatz pro Runde und Tageslimit für Gewinne und Verluste, pro Server einstellbar |

Regeln für die Bank:

- Beträge sind ganze Zahlen (kleinste Einheit der Währung).
- Jede Änderung eines Saldos ist ein unveränderlicher Eintrag im Buchungsbuch (Ledger). Der Saldo wird daraus geprüft, nicht überschrieben.
- Jede Buchung läuft in einer atomaren Transaktion. Eine Buchung, die nicht vollständig gelingt, wird komplett zurückgerollt.
- Buchungen sind idempotent: Ein doppelt ausgelöster Befehl darf nicht doppelt buchen.
- Cooldowns gelten für Täglich, Spiele und Überweisungen.

## 6. Management

### 6.1 Auto-Rollen

Status: Bot fertig, Dashboard offen.

- Rollen bei Beitritt des Mitglieds.
- Rollen bei Reaktion auf eine Nachricht (Reaktionsrollen).
- Regeln pro Server, im Dashboard und per `/autorollen` verwaltbar.

### 6.2 Auto-Mod

Status: Bot fertig, Dashboard offen.

- Spam (Nachrichtenfrequenz, Wiederholungen)
- Links (Erlaubt- und Sperrliste)
- Wortfilter
- Massen-Erwähnungen
- Raid-Schutz (viele Beitritte in kurzer Zeit)
- Strafen in Stufen (z. B. Warnung, Timeout, Kick, Ban). Die Stufen gehören zu den Regeln und werden über `/automod` angelegt und geändert, im Dashboard unter Auto-Mod (entschieden, 2026-12-19).

### 6.3 Join- und Leave-Audit

Beitritte, Austritte, Kicks und Bans werden protokolliert. Wer jemanden gekickt oder eine Rolle geändert hat, ergibt sich nur aus dem Discord-Audit-Log. Der Bot kann diese Angabe nur mit der Berechtigung „Audit-Log anzeigen“ lesen.

### 6.4 Mitglieder und Moderation

Status: Bot fertig, Dashboard offen.

Die Seite „Mitglieder“ im Dashboard. Dieselben Aktionen gibt es per Befehl (Abschnitt 9).

- **Liste:** Alle Mitglieder des Servers, mit Suche.
- **Rollen:** Rollen pro Mitglied geben und entziehen. Der Bot kann nur Rollen unterhalb seiner eigenen Rolle in der Discord-Hierarchie vergeben.
- **Moderation:** Warnen, Timeout, Kick, Bann, Aufheben, jeweils mit Grund.
  - Timeout-Dauer: 10 Minuten, 1 Stunde, 1 Tag oder 7 Tage.
  - Kick und Bann verlangen eine Bestätigung.
  - Warnen hat keine Wirkung in Discord. Die Warnung wird gespeichert und im Verlauf angezeigt.
- **Verlauf:** Alle Maßnahmen gegen ein Mitglied (Warnungen, Timeouts, Kicks, Banns, Aufhebungen).
- **Spitzname:** Ändern.
- **Audit:** Jede Maßnahme und jede Rollenänderung landet im Audit-Log (Abschnitt 7).

### 6.5 Erkennung von Profiländerungen

Der Bot erkennt und protokolliert Änderungen an Avatar, Benutzername und Spitzname. Die Erkennung läuft über die Discord-Ereignisse für Mitglieder und Benutzer. Für das Ereignis für Benutzeränderungen kann zusätzlich der Presence-Intent nötig sein; das ist beim Aufsetzen zu prüfen.

## 7. Audit-Log

Status: Bot fertig, Dashboard offen.

- **Umfang:** Jede relevante Aktion des Bots und jede Änderung über das Dashboard oder einen Slash-Command wird protokolliert (Quelle „Dashboard“ oder „Befehl“). Dazu gehören Musik, Tickets, Bank, Auto-Mod, Rollen, Mitglieder und Moderation, Nutzerdaten, Einstellungen und Log-Löschungen (ohne personenbezogene Details). Die Liste der Ereignistypen wird im Projekt geführt, sie ist noch offen.
- **Filter:** Nach Server, Ereignistyp, Nutzer, Zeitraum und Ziel.
- **Export:** Als CSV oder JSON, pro Server.
- **Aufbewahrung:** Kein automatisches Löschen. Einträge bleiben, bis ein Admin sie von Hand löscht (im Dashboard oder per Befehl) (Abschnitt 11).

## 8. Web-Dashboard

| Seite | Inhalt |
|---|---|
| Übersicht | Server auswählen, Status des Bots, letzte Ereignisse |
| Musik | Aktueller Titel, Queue, Playlists, Live-Aktionen |
| Tickets | Panels, Kategorien, Support-Gruppen, offene und geschlossene Tickets, Transkripte |
| Casino und Bank | Einstellungen, Limits, Rangliste, Konten (Ansicht und Korrektur über Ledger-Buchung) |
| Management | Auto-Rollen, Auto-Mod-Regeln, Strafen-Stufen |
| Mitglieder | Liste aller Mitglieder mit Suche, Rollen pro Mitglied, Moderation (Warnen, Timeout, Kick, Bann, Aufheben), Verlauf der Maßnahmen (Abschnitt 6.4) |
| Audit-Log | Filter, Export, manuelles Löschen je Typ, Zeitraum oder Nutzer |
| Nutzerdaten | Bearbeitung der Löschwünsche aus der Ticket-Kategorie „Datenschutz“: Suche nach Nutzer, Export als JSON, Löschen, Bank-Ledger anonymisieren (Abschnitt 11) |
| Einstellungen | Rolle „zd-c bot verwaltung“ pro Server (Zuweisung neu setzbar), Sprache, Speichergröße je Log-Typ |

Jede Seite zeigt Aktionen, die auch als Slash-Command verfügbar sind (Abschnitt 9). Die Seiten sind nur Aufrufer derselben Aktionen.

**Live-Aktionen (entschieden, 2026-12-19):** Befehle aus dem Dashboard (z. B. Track überspringen, Ticket schließen, Einstellungen anwenden) gehen über die interne HTTP-API des Bots. Sie ist nur im Docker-Netz erreichbar und mit einem gemeinsamen Geheimnis (`BOT_INTERNAL_SECRET`) abgesichert. Die Antwort mit Erfolg oder Fehler kommt sofort zurück. Begründung in Abschnitt 12.

**Live-Anzeigen** (Queue, Player-Status): Das Dashboard bekommt Änderungen per Server-Sent Events oder WebSocket im Browser. Den Zustand holt es per HTTP vom Bot.

**Zugang:** Das Dashboard ist nur über HTTPS erreichbar (Abschnitt 12). Der direkte Zugriff per `http://<ip>:<port>` wird nicht unterstützt; er dient nur dem Aufsetzen im internen Netz und erlaubt keinen Login.

## 9. Aktionen über Dashboard und Slash-Commands

**Entschieden (2026-12-19):** Alles, was im Dashboard geht, geht immer auch per Slash-Command im Discord. Es gibt keine Dashboard-only-Funktionen. Die frühere Ausnahme „komplexe Bearbeitung bleibt Dashboard-only“ (lange Listen, Auswertungen, Nutzerdaten und Löschwünsche, Löschen von Logs) entfällt. Dazu gehören Einstellungen, Musik, Tickets, Bank- und Casino-Verwaltung, Mitglieder und Rollen, Moderation, Auto-Mod, Auto-Rollen, Audit-Log, Nutzerdaten und Log-Löschung. Dashboard und Befehle führen dieselbe Aktion aus und schreiben in dieselbe Datenbank. Änderungen sind sofort in beiden sichtbar.

**Gemeinsame Aktionsschicht:** Jede Funktion ist einmal als Aktion definiert: Name, Eingabeschema, Rechteprüfung, Audit-Eintrag und Ergebnis (TECHNICAL.md, Abschnitt 5.2). Dashboard-Route und Slash-Command sind dünne Aufrufer derselben Aktion, nie getrennte Logik. Die Einstellungen sind ein Teil dieser Schicht.

**Aktions-Register:** Ein Register listet je Aktion ihre Dashboard-Route und ihren Slash-Command. Ein Test schlägt fehl, wenn eine Aktion eines von beiden nicht hat (bisher wird nur der Slash-Command geprüft). Neue Funktionen ohne beide Wege gelten als nicht fertig.

**Befehlsstruktur (entschieden, 2026-12-19):** Befehlsgruppen je Bereich. Namen deutsch mit englischer Lokalisierung (Discord Command-Localization), Texte aus den Sprachdateien.

| Befehl | Inhalt |
|---|---|
| `/einstellungen` | Alle Einstellungen aller Module, zwei gleichwertige Wege (siehe Bedienung unten): direkt per Optionen `kategorie`, `option`, `wert` oder ohne Angaben als Embed-Panel mit Buttons und Auswahlmenüs. Kategorien: `allgemein` (Währung und Startguthaben, Verwaltungsrolle), `sprache` (Sprache pro Server), `musik`, `tickets`, `casino`, `automod` (Schalter und Standardwerte, z. B. an und aus, Log-Kanal; Strafen-Stufen stehen unter `/automod`), `autorollen`, `logs` (Log-Kanäle, Ereignistypen an und aus). Überblick: ohne Angaben das Embed-Panel, mit `kategorie` und `option` ohne `wert` der aktuelle Wert. |
| `/musik` | Wiedergabe, Queue, Playlists, Teilen |
| `/ticket` | Ticket öffnen, Ticket bearbeiten (übernehmen, zuweisen, Priorität, Status, schließen), Panels und Support-Gruppen |
| `/bank` | Konto, täglich, Überweisung, Rangliste, Korrektur per Ledger-Buchung (Verwaltung) |
| `/casino` | Blackjack, Roulette |
| `/mitglied` | `info`, `liste` (mit Suche), `rolle-geben`, `rolle-entfernen` |
| `/mod` | `warn`, `timeout`, `kick`, `ban`, `aufheben`, `verlauf` |
| `/automod` | Regeln und Strafen-Stufen anlegen, anzeigen und ändern. Schalter und Standardwerte des Auto-Mods stehen unter `/einstellungen kategorie:automod` |
| `/autorollen` | Auto-Rollen-Regeln anzeigen und ändern |
| `/log` | `anzeigen` (mit Filter), `exportieren` (CSV oder JSON), `löschen` (mit Bestätigung) |
| `/nutzerdaten` | `suchen`, `exportieren`, `löschen` (mit Bestätigung, nur Verwaltungsrolle) |

Status Einstellungen (`/einstellungen`): Bot fertig, Dashboard offen.

**Bedienung von `/einstellungen` (entschieden, 2026-12-19):** Der Befehl hat zwei gleichwertige Wege.
1. **Direkt per Optionen:** `/einstellungen kategorie:<…> option:<…> [wert:<…>]`. `kategorie` ist eine feste Auswahl. `option` ist ein Autocomplete-Feld, das nur die Optionen der gewählten Kategorie anbietet. `wert` ist optional und eine Text-Option (STRING) mit Autocomplete (Ja/Nein, Zahlen, Kanal- oder Rollen-ID). Ohne `wert` zeigt der Bot den aktuellen Wert, mit `wert` setzt er ihn (Prüfung und Grenzen aus dem Schema). Es gibt keinen eigenen Typ pro Einstellung. Kategorie und Option sind Optionen und keine Unterbefehle, damit die Discord-Grenzen für Untergruppen und Auswahllisten nicht greifen (Autocomplete liefert höchstens 25 Vorschläge).
2. **Als Embed mit Buttons:** `/einstellungen` ohne Angaben öffnet ein Panel (Embed) mit einer Kategorieauswahl (Select-Menü oder Buttons). Eine Kategorie zeigt ihre aktuellen Werte als Embed. Schalter (Ja/Nein) sind Buttons, Auswahlwerte (Sprache, Kanal, Rolle) Select-Menüs, Text und Zahlen öffnen ein Modal. Jede Änderung wird sofort gespeichert, das Embed aktualisiert sich. Die Antwort ist nur für den Aufrufer sichtbar (ephemeral). Nach kurzer Zeit ohne Bedienung werden die Buttons deaktiviert.

Beide Wege rufen dieselbe Aktion der gemeinsamen Aktionsschicht auf, schreiben denselben Audit-Eintrag (Quelle „Befehl“) und prüfen dieselben Rechte (Verwaltungsrolle oder Server-Eigentümer, Prüfung im Bot). Das Dashboard ist ein dritter Weg auf dieselbe Aktion. Die Optionen je Kategorie kommen aus einem Schema in `packages/shared`, aus dem Dashboard-Formulare, Autocomplete und Embed-Panel erzeugt werden.

**Aufteilung `/einstellungen` und Bereichsbefehle (2026-12-19):** `/einstellungen` ist der Weg für alle **Einstellungen** (Schalter und Standardwerte) aller Module. `/automod`, `/autorollen` und `/log` halten **Regeln, Strafen-Stufen, Listen und Aktionen** (Regel anlegen, Strafen-Stufe ändern, Liste anzeigen, Log anzeigen, exportieren und löschen).

**Grenzen von Discord und Umgang damit (festgehalten):**
- Befehle haben höchstens 2 Ebenen (Gruppe → Untergruppe → Befehl) und eine begrenzte Zahl an Optionen. Deshalb wenige Gruppen mit Untergruppen.
- Antworten sind auf eine Nachrichtengröße begrenzt. Listen und Logs kommen als seitenweise Antwort mit Embed und Blättern-Buttons.
- Exporte kommen als Dateianhang (CSV oder JSON), nur für Berechtigte und ephemeral, also nur kurz und nur für den Auslösenden sichtbar.
- Lange Eingaben laufen über Modals.
- Riskante Aktionen (Kick, Bann, Löschen) brauchen einen Bestätigungs-Button.
- Discord begrenzt die Zahl der Top-Level-Befehle. Sie wird beim Ausbau im Blick behalten.

**Rechte:**
- Verwaltungs- und Moderationsbefehle (`/einstellungen`, `/mitglied`, `/mod`, `/automod`, `/autorollen`, `/log`, `/nutzerdaten`, Bank-Korrekturen) nur für die Rolle „zd-c bot verwaltung“ und den Server-Eigentümer. Prüfung im Bot. Zusätzlich setzt der Bot `default_member_permissions` als Sichtbarkeitsvorgabe (Vorschlag: „Server verwalten“). Das ist keine alleinige Prüfung.
- Normale Nutzerbefehle (Musik hören, Ticket öffnen, Bank, Casino) stehen allen Mitgliedern offen. Die Bearbeitung eines Tickets richtet sich nach der Support-Gruppe (Abschnitt 4).
- Nutzerdaten-Löschung per Befehl verlangt zusätzlich einen Bestätigungsschritt und bleibt der Verwaltungsrolle vorbehalten.

**Audit:** Jede Aktion schreibt einen Eintrag mit der Quelle „Befehl“ oder „Dashboard“ (Abschnitt 7).

## 10. Benutzer- und Rechtekonzept

- **Dashboard-Zugang:** Anmeldung über Discord (OAuth2). Ein Benutzer sieht nur die Server, auf denen er die Rolle „zd-c bot verwaltung“ trägt. Der Server-Eigentümer hat immer Zugang. Die Rolle ist der Standardname; der Bot speichert pro Server ihre ID, sodass sie im Dashboard oder per Befehl `/einstellungen kategorie:allgemein option:Verwaltungsrolle` neu zugewiesen werden kann. Der Bot legt die Rolle automatisch an, sobald er zu einem Server hinzugefügt wird (entschieden, 2026-12-19), falls sie nicht schon existiert. Dafür braucht er die Berechtigung „Rollen verwalten“.
- **Rechte pro Modul:** Noch nicht festgelegt. Feinere Rechte (Lesen und Ändern je Modul) sind eine spätere Option und werden nicht umgesetzt, bis sie entschieden sind.
- **Ticket-Rechte:** Über die Support-Gruppen (Abschnitt 4).
- **Befehle für Verwaltung und Moderation:** Nur für die Rolle „zd-c bot verwaltung“ und den Server-Eigentümer, geprüft im Bot (Abschnitt 9). Normale Nutzerbefehle (Musik, Tickets, Bank, Casino) stehen allen Mitgliedern offen.
- **Bot-Rechte auf dem Server:** Nur die Discord-Berechtigungen, die der Bot tatsächlich braucht. Die Liste steht in [TECHNICAL.md](TECHNICAL.md), Abschnitt 6.

## 11. Datenschutz und Rechtliches

Status Nutzerdaten (Löschwünsche): Bot fertig, Dashboard offen.

- **Personenbezug:** Das Audit-Log („für alles“) und die Ticket-Transkripte enthalten personenbezogene Daten (Discord-IDs, Nachrichteninhalte, Zeitpunkte).
- **Aufbewahrung (entschieden, 2026-12-19):** Kein automatisches Löschen. Alle Logs, Transkripte und Ereignisse bleiben, bis ein Admin sie von Hand löscht (im Dashboard oder per Befehl), je Ereignistyp, Zeitraum oder Nutzer.
  - Ohne Löschung wächst der Speicher. Das Dashboard zeigt die Größe je Log-Typ.
  - Der Betreiber des Bots ist selbst für den Datenschutz verantwortlich (Speicherung, Löschung, Information der Nutzer).
- **Löschung:** Nur manuell durch einen Admin, im Dashboard oder per Befehl (`/log löschen`, `/nutzerdaten löschen`), je Ereignistyp, Zeitraum oder Nutzer. Jede Löschung verlangt eine Bestätigung.
- **Hinweis an Nutzer:** Der Server muss die Nutzer darüber informieren, dass protokolliert wird (z. B. über Regeln oder eine Datenschutz-Information). Der Bot kann einen Hinweis im Ticket-Panel und beim Beitritt zeigen.
- **Löschwunsch (entschieden, 2026-12-19):** Der Nutzer öffnet ein Ticket in der festen Ticket-Kategorie „Datenschutz“. Diese Kategorie ist Standard und auf jedem Server vorhanden. Der Admin (Rolle „zd-c bot verwaltung“) bearbeitet das Ticket im Dashboard unter „Nutzerdaten“ oder per Befehl `/nutzerdaten`: Suche nach dem Nutzer, Export aller zu ihm gespeicherten Daten als JSON, Löschen. Beim Löschen werden persönliche Inhalte (Nachrichteninhalte, Transkripte, Namen, Avatare) entfernt oder durch „Gelöschter Nutzer“ ersetzt. Bank-Ledger-Einträge werden nicht gelöscht, sondern anonymisiert (Nutzer-ID durch ein Pseudonym), damit die Summen stimmen. Jede Löschung erzeugt einen Audit-Eintrag ohne personenbezogene Details.
- **Musik:** Das YouTube-Risiko aus Abschnitt 3 gilt auch rechtlich. Der Betreiber trägt das Risiko.
- **Glücksspiel:** Siehe Abschnitt 5. Virtuelle Währung ohne Echtgeld-Bezug.

## 12. Entscheidungen und offene Punkte

### Entschieden (2026-12-19)

- **Mehrere Server:** alles pro `guild_id`, Einstellungen je Server im Dashboard und per Befehl.
- **Musik „Share“:** beides. Playlist mit anderen Nutzern teilen (Share-Code/Link oder Freigabe an Nutzer/Server) und „Now Playing“-Karte im Kanal posten.
- **Währung:** „ZD-Coins“, Startguthaben 50000 (Standardwert pro Server, im Dashboard änderbar).
- **Sprache:** Deutsch und Englisch. Sprache pro Server einstellbar, pro Nutzer optional. Texte in Sprachdateien, nie im Code. Das Dashboard ist zweisprachig.
- **HTTPS ist Pflicht (entschieden, 2026-12-19):** Der Benutzer muss das Dashboard über eine HTTPS-Verbindung erreichen. Die Adresse trägt er in der `.env` als `PUBLIC_URL` ein (Pflichtvariable, beginnt mit `https://`, z. B. `https://bot.example.de`). Sie steht nie im Code. Der Stack enthält weiterhin keinen Proxy und kein TLS. Das Dashboard liefert nur HTTP auf `DASHBOARD_PORT`. Der Betreiber setzt seinen eigenen Proxy mit Zertifikat davor (z. B. Nginx Proxy Manager), der den Port abgreift. Dafür ist `TRUST_PROXY=true` die erwartete Einstellung. Die Redirect-URL ist immer `<PUBLIC_URL>/auth/callback`; der Betreiber trägt sie im Developer Portal ein. Sie wird nicht mehr aus der Anfrage gebildet. Fehlt `PUBLIC_URL` oder beginnt sie nicht mit `https://`, startet das Dashboard nicht und schreibt eine klare Fehlermeldung ins Log. Sitzungs-Cookies sind immer `Secure`, `HttpOnly` und `SameSite=Lax`.
- **Dashboard-Login und Zugriff (entschieden, 2026-12-19):** Discord OAuth2. Zugriff pro Server nur für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf diesem Server, der Server-Eigentümer immer. Die Rolle wird pro Server über ihre ID gespeichert und kann neu zugewiesen werden. Das ersetzt die bisherige Regel „Server verwalten oder konfigurierte Rolle“.
- **Löschwünsche (entschieden, 2026-12-19):** Über die feste Ticket-Kategorie „Datenschutz“ (Abschnitt 11). Der Slash-Command `/datenschutz` entfällt.
- **Frontend und ORM (auf Empfehlung, 2026-12-19):** React mit Vite und TypeScript, Fastify, Drizzle. Der Auftraggeber hat die Wahl der Technik freigegeben (TECHNICAL.md, Abschnitt 1).
- **Musikquellen:** YouTube und Spotify. Spotify nur als Metadatenquelle, Wiedergabe über YouTube. Das YouTube-Risiko bleibt als Hinweis in Abschnitt 3.
- **Dashboard-Live-Aktionen:** interne HTTP-API des Bots (`BOT_INTERNAL_SECRET`, nur im Docker-Netz). Begründung: direkte Antwort mit Erfolg oder Fehler, kein Umweg über die Datenbank, einfach zu testen. Live-Anzeigen per SSE oder WebSocket zum Browser. Verworfen: PostgreSQL LISTEN/NOTIFY, weil keine Antwort zurückkommt und Nachrichten bei einem Neustart des Bots verloren gehen.
- **Aufbewahrung:** kein automatisches Löschen. Logs, Transkripte und Ereignisse werden nur von Hand gelöscht, im Dashboard oder per Befehl (je Typ, Zeitraum, Nutzer). Abschnitt 11.
- **Redirect (entschieden, 2026-12-19):** Die Redirect-URL ist immer `<PUBLIC_URL>/auth/callback`, vom Benutzer im Developer Portal eingetragen. Sie wird nicht aus der Anfrage gebildet.
- **Dashboard-Parität per Slash-Commands (entschieden, 2026-12-19):** Alles, was im Dashboard geht, auch per Slash-Command im Discord. Ersetzt die frühere Ausnahme „komplexe Bearbeitung bleibt Dashboard-only“. Es gibt keine Dashboard-only-Funktionen mehr. Beide Wege führen dieselbe Aktion aus und schreiben in dieselbe Datenbank (Abschnitt 9).
- **Rollen automatisch anlegen (entschieden, 2026-12-19):** Der Bot legt „zd-c bot verwaltung“ an, sobald er zu einem Server hinzugefügt wird (Abschnitt 10).
- **Bedienwege von `/einstellungen` (entschieden, 2026-12-19):** Zwei gleichwertige Wege: direkt per Optionen (`kategorie`, `option`, `wert`) oder ohne Angaben als Embed-Panel mit Buttons und Auswahlmenüs. Beide rufen dieselbe Aktion auf, schreiben denselben Audit-Eintrag (Quelle „Befehl“) und prüfen dieselben Rechte. Kategorie und Option sind Optionen statt Unterbefehle (Abschnitt 9).
- **Aufteilung `/einstellungen` und Bereichsbefehle (entschieden, 2026-12-19):** `/einstellungen` für alle Schalter und Standardwerte aller Module (Abschnitt 9). `/automod`, `/autorollen` und `/log` für Regeln, Strafen-Stufen, Listen und Aktionen.
- **Kategorie `sprache` (entschieden, 2026-12-19):** Sprache ist eine eigene Kategorie von `/einstellungen` und nicht mehr Teil von `allgemein`. Die Kategorienliste ist überall einheitlich: `allgemein`, `sprache`, `musik`, `tickets`, `casino`, `automod`, `autorollen`, `logs`.
- **Strafen-Stufen des Auto-Mods (entschieden, 2026-12-19):** Verwarnung, Timeout, Kick und Bann gehören zu den Regeln. Angelegt und geändert werden sie über `/automod` und im Dashboard bei Auto-Mod, nicht über `/einstellungen`. `/einstellungen kategorie:automod` hält nur Schalter und Standardwerte (z. B. Auto-Mod an und aus, Log-Kanal für Auto-Mod).
- **Kategorie `anzeigen` entfällt (entschieden, 2026-12-19):** Der Überblick kommt vom Embed-Panel (`/einstellungen` ohne Angaben) und von `/einstellungen kategorie:<…> option:<…>` ohne `wert`.

### Noch offen

- Keine.
