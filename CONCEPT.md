# zd-c bot – Konzept

Das *Was*: Funktionen, Abläufe und Entscheidungen. Das *Wie* steht in [TECHNICAL.md](TECHNICAL.md).

Stand: Anforderungen vom 2026-12-19. Noch nichts implementiert. Alles, was als „Vorschlag“ markiert ist, ist nicht entschieden.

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

| Funktion | Beschreibung |
|---|---|
| Wiedergabe | Abspielen per Suchbegriff oder Link (YouTube, Spotify-Link wird zu einer Suche aufgelöst). Play, Stop, Pause, Überspringen |
| Queue | Warteschlange pro Server: anzeigen, umsortieren, entfernen, leeren |
| Playlists | Pro Nutzer und pro Server. Anlegen, Titel hinzufügen und entfernen, Playlist in die Queue laden |
| Share | Playlist mit anderen Nutzern teilen (Share-Code/Link oder Freigabe an Nutzer/Server) und „Now Playing“-Karte im Kanal posten (Abschnitt 12) |
| Dashboard | Anzeige des aktuellen Titels und der Queue; Live-Aktionen (Überspringen, Stop) über die interne HTTP-API des Bots (Abschnitt 8) |

Risiko: YouTube-Wiedergabe durch Bots verstößt gegen die YouTube-Nutzungsbedingungen und kann jederzeit blockiert werden. Alternativen sind eigene Audiodateien oder Radio-Streams. Quellen sind YouTube und Spotify; Spotify nur als Metadatenquelle, die Wiedergabe läuft über YouTube (Abschnitt 12).

## 4. Tickets

- **Panels:** Ein Panel steht in einem Kanal und zeigt Schaltflächen je Ticket-Kategorie (z. B. Support, Bewerbung).
- **Ticket erstellen:** Per Button öffnet der Bot einen privaten Kanal oder Thread für den Nutzer und die zuständige Support-Gruppe.
- **Support-Gruppen:** Eine Gruppe ist eine Rolle, die einer Kategorie zugeordnet ist. Mitglieder dieser Rolle sehen die Tickets der Kategorie.
- **Verwalten:** Ticket übernehmen, an ein Mitglied zuweisen, Priorität setzen (niedrig, normal, hoch), Status ändern.
- **Schließen:** Beim Schließen wird ein Transkript erstellt und gespeichert. Das Transkript ist personenbezogen (Abschnitt 11).
- **Rechte:** Wer ein Ticket sehen und bearbeiten darf, richtet sich nach der Support-Gruppe und den Rechten aus Abschnitt 10.

## 5. Casino und Bank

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

- Rollen bei Beitritt des Mitglieds.
- Rollen bei Reaktion auf eine Nachricht (Reaktionsrollen).
- Regeln pro Server, im Dashboard verwaltbar.

### 6.2 Auto-Mod

- Spam (Nachrichtenfrequenz, Wiederholungen)
- Links (Erlaubt- und Sperrliste)
- Wortfilter
- Massen-Erwähnungen
- Raid-Schutz (viele Beitritte in kurzer Zeit)
- Strafen in Stufen (z. B. Warnung, Timeout, Kick, Ban). Die Stufen sind pro Regel einstellbar.

### 6.3 Join- und Leave-Audit

Beitritte, Austritte, Kicks und Bans werden protokolliert. Wer jemanden gekickt oder eine Rolle geändert hat, ergibt sich nur aus dem Discord-Audit-Log. Der Bot kann diese Angabe nur mit der Berechtigung „Audit-Log anzeigen“ lesen.

### 6.4 Benutzer bearbeiten

Über das Dashboard und über Befehle: Timeout, Kick, Ban, Rollen ändern, Spitzname ändern. Jede Aktion landet im Audit-Log (Abschnitt 7).

### 6.5 Erkennung von Profiländerungen

Der Bot erkennt und protokolliert Änderungen an Avatar, Benutzername und Spitzname. Die Erkennung läuft über die Discord-Ereignisse für Mitglieder und Benutzer. Für das Ereignis für Benutzeränderungen kann zusätzlich der Presence-Intent nötig sein; das ist beim Aufsetzen zu prüfen.

## 7. Audit-Log

- **Umfang:** Jede relevante Aktion des Bots und jede Änderung über das Dashboard wird protokolliert. Dazu gehören Musik, Tickets, Bank, Auto-Mod, Rollen und Einstellungen. Die Liste der Ereignistypen wird im Projekt geführt, sie ist noch offen.
- **Filter:** Nach Server, Ereignistyp, Nutzer, Zeitraum und Ziel.
- **Export:** Als CSV oder JSON, pro Server.
- **Aufbewahrung:** Kein automatisches Löschen. Einträge bleiben, bis ein Admin sie im Dashboard von Hand löscht (Abschnitt 11).

## 8. Web-Dashboard

| Seite | Inhalt |
|---|---|
| Übersicht | Server auswählen, Status des Bots, letzte Ereignisse |
| Musik | Aktueller Titel, Queue, Playlists, Live-Aktionen |
| Tickets | Panels, Kategorien, Support-Gruppen, offene und geschlossene Tickets, Transkripte |
| Casino und Bank | Einstellungen, Limits, Rangliste, Konten (Ansicht und Korrektur über Ledger-Buchung) |
| Management | Auto-Rollen, Auto-Mod-Regeln, Strafen-Stufen, Benutzer bearbeiten |
| Audit-Log | Filter, Export, manuelles Löschen je Typ, Zeitraum oder Nutzer |
| Nutzerdaten | Bearbeitung der Löschwünsche aus der Ticket-Kategorie „Datenschutz“: Suche nach Nutzer, Export als JSON, Löschen, Bank-Ledger anonymisieren (Abschnitt 11) |
| Einstellungen | Rolle „zd-c bot verwaltung“ pro Server (Zuweisung neu setzbar), Sprache, Speichergröße je Log-Typ |

**Live-Aktionen (entschieden, 2026-12-19):** Befehle aus dem Dashboard (z. B. Track überspringen, Ticket schließen, Einstellungen anwenden) gehen über die interne HTTP-API des Bots. Sie ist nur im Docker-Netz erreichbar und mit einem gemeinsamen Geheimnis (`BOT_INTERNAL_SECRET`) abgesichert. Die Antwort mit Erfolg oder Fehler kommt sofort zurück. Begründung in Abschnitt 12.

**Live-Anzeigen** (Queue, Player-Status): Das Dashboard bekommt Änderungen per Server-Sent Events oder WebSocket im Browser. Den Zustand holt es per HTTP vom Bot.

**Zugang:** Das Dashboard ist nur über HTTPS erreichbar (Abschnitt 12). Der direkte Zugriff per `http://<ip>:<port>` wird nicht unterstützt; er dient nur dem Aufsetzen im internen Netz und erlaubt keinen Login.

## 9. Konfiguration per Slash-Commands

**Entschieden (2026-12-19):** Alles, was der Benutzer im Dashboard einstellen kann, lässt sich zusätzlich per Slash-Command im Discord einstellen. Dashboard und Commands schreiben dieselben Einstellungen in dieselbe Datenbank. Änderungen sind sofort in beiden sichtbar. Das Dashboard bleibt der vollständige Weg. Die Commands decken die Einstellungen und mindestens die Alltagsaktionen ab.

Vorschlag für die Gruppenstruktur (Befehlsnamen deutsch, englische Lokalisierung über Discord Command-Localization, Texte aus den Sprachdateien):

| Befehl | Inhalt |
|---|---|
| `/einstellungen allgemein` | Sprache, Währung und Startguthaben, Verwaltungsrolle |
| `/einstellungen musik` | Musikeinstellungen des Servers |
| `/einstellungen tickets` | Kategorien, Panel senden, Support-Gruppen |
| `/einstellungen casino` | Limits, Cooldowns |
| `/einstellungen automod` | Auto-Mod-Regeln und Strafen-Stufen |
| `/einstellungen autorollen` | Auto-Rollen-Regeln |
| `/einstellungen logs` | Log-Kanäle, Ereignistypen an und aus |
| `/einstellungen anzeigen` | Aktuelle Einstellungen anzeigen |

**Rechte:** Konfigurationsbefehle nur für Mitglieder mit der Rolle „zd-c bot verwaltung“ und für den Server-Eigentümer. Die Prüfung erfolgt im Bot. Zusätzlich wird „Server verwalten“ als Standard-Berechtigung der Befehle gesetzt, damit Discord sie nur Verwaltern anzeigt. Diese Discord-Einstellung ist eine Sichtbarkeit, keine alleinige Prüfung.

**Audit:** Jede Änderung erzeugt einen Audit-Eintrag mit der Quelle „Befehl“ oder „Dashboard“ (Abschnitt 7).

**Nur im Dashboard:** Komplexe Bearbeitung bleibt dem Dashboard vorbehalten, etwa lange Listen, Auswertungen, Nutzerdaten und das Löschen von Logs.

## 10. Benutzer- und Rechtekonzept

- **Dashboard-Zugang:** Anmeldung über Discord (OAuth2). Ein Benutzer sieht nur die Server, auf denen er die Rolle „zd-c bot verwaltung“ trägt. Der Server-Eigentümer hat immer Zugang. Die Rolle ist der Standardname; der Bot speichert pro Server ihre ID, sodass sie im Dashboard oder per Befehl `/einstellungen allgemein` neu zugewiesen werden kann. Der Bot legt die Rolle automatisch an, sobald er zu einem Server hinzugefügt wird (entschieden, 2026-12-19), falls sie nicht schon existiert. Dafür braucht er die Berechtigung „Rollen verwalten“.
- **Rechte pro Modul:** Noch nicht festgelegt. Feinere Rechte (Lesen und Ändern je Modul) sind eine spätere Option und werden nicht umgesetzt, bis sie entschieden sind.
- **Ticket-Rechte:** Über die Support-Gruppen (Abschnitt 4).
- **Konfiguration per Befehl:** Nur für die Rolle „zd-c bot verwaltung“ und den Server-Eigentümer, geprüft im Bot (Abschnitt 9).
- **Bot-Rechte auf dem Server:** Nur die Discord-Berechtigungen, die der Bot tatsächlich braucht. Die Liste steht in [TECHNICAL.md](TECHNICAL.md), Abschnitt 6.

## 11. Datenschutz und Rechtliches

- **Personenbezug:** Das Audit-Log („für alles“) und die Ticket-Transkripte enthalten personenbezogene Daten (Discord-IDs, Nachrichteninhalte, Zeitpunkte).
- **Aufbewahrung (entschieden, 2026-12-19):** Kein automatisches Löschen. Alle Logs, Transkripte und Ereignisse bleiben, bis ein Admin sie im Dashboard von Hand löscht, je Ereignistyp, Zeitraum oder Nutzer.
  - Ohne Löschung wächst der Speicher. Das Dashboard zeigt die Größe je Log-Typ.
  - Der Betreiber des Bots ist selbst für den Datenschutz verantwortlich (Speicherung, Löschung, Information der Nutzer).
- **Löschung:** Nur manuell durch einen Admin im Dashboard, je Ereignistyp, Zeitraum oder Nutzer.
- **Hinweis an Nutzer:** Der Server muss die Nutzer darüber informieren, dass protokolliert wird (z. B. über Regeln oder eine Datenschutz-Information). Der Bot kann einen Hinweis im Ticket-Panel und beim Beitritt zeigen.
- **Löschwunsch (entschieden, 2026-12-19):** Der Nutzer öffnet ein Ticket in der festen Ticket-Kategorie „Datenschutz“. Diese Kategorie ist Standard und auf jedem Server vorhanden. Der Admin (Rolle „zd-c bot verwaltung“) bearbeitet das Ticket im Dashboard unter „Nutzerdaten“: Suche nach dem Nutzer, Export aller zu ihm gespeicherten Daten als JSON, Löschen. Beim Löschen werden persönliche Inhalte (Nachrichteninhalte, Transkripte, Namen, Avatare) entfernt oder durch „Gelöschter Nutzer“ ersetzt. Bank-Ledger-Einträge werden nicht gelöscht, sondern anonymisiert (Nutzer-ID durch ein Pseudonym), damit die Summen stimmen. Jede Löschung erzeugt einen Audit-Eintrag ohne personenbezogene Details.
- **Musik:** Das YouTube-Risiko aus Abschnitt 3 gilt auch rechtlich. Der Betreiber trägt das Risiko.
- **Glücksspiel:** Siehe Abschnitt 5. Virtuelle Währung ohne Echtgeld-Bezug.

## 12. Entscheidungen und offene Punkte

### Entschieden (2026-12-19)

- **Mehrere Server:** alles pro `guild_id`, Einstellungen je Server im Dashboard.
- **Musik „Share“:** beides. Playlist mit anderen Nutzern teilen (Share-Code/Link oder Freigabe an Nutzer/Server) und „Now Playing“-Karte im Kanal posten.
- **Währung:** „ZD-Coins“, Startguthaben 50000 (Standardwert pro Server, im Dashboard änderbar).
- **Sprache:** Deutsch und Englisch. Sprache pro Server einstellbar, pro Nutzer optional. Texte in Sprachdateien, nie im Code. Das Dashboard ist zweisprachig.
- **HTTPS ist Pflicht (entschieden, 2026-12-19):** Der Benutzer muss das Dashboard über eine HTTPS-Verbindung erreichen. Die Adresse trägt er in der `.env` als `PUBLIC_URL` ein (Pflichtvariable, beginnt mit `https://`, z. B. `https://bot.example.de`). Sie steht nie im Code. Der Stack enthält weiterhin keinen Proxy und kein TLS. Das Dashboard liefert nur HTTP auf `DASHBOARD_PORT`. Der Betreiber setzt seinen eigenen Proxy mit Zertifikat davor (z. B. Nginx Proxy Manager), der den Port abgreift. Dafür ist `TRUST_PROXY=true` die erwartete Einstellung. Die Redirect-URL ist immer `<PUBLIC_URL>/auth/callback`; der Betreiber trägt sie im Developer Portal ein. Sie wird nicht mehr aus der Anfrage gebildet. Fehlt `PUBLIC_URL` oder beginnt sie nicht mit `https://`, startet das Dashboard nicht und schreibt eine klare Fehlermeldung ins Log. Sitzungs-Cookies sind immer `Secure`, `HttpOnly` und `SameSite=Lax`.
- **Dashboard-Login und Zugriff (entschieden, 2026-12-19):** Discord OAuth2. Zugriff pro Server nur für Mitglieder mit der Rolle „zd-c bot verwaltung“ auf diesem Server, der Server-Eigentümer immer. Die Rolle wird pro Server über ihre ID gespeichert und kann neu zugewiesen werden. Das ersetzt die bisherige Regel „Server verwalten oder konfigurierte Rolle“.
- **Löschwünsche (entschieden, 2026-12-19):** Über die feste Ticket-Kategorie „Datenschutz“ (Abschnitt 11). Der Slash-Command `/datenschutz` entfällt.
- **Frontend und ORM (auf Empfehlung, 2026-12-19):** React mit Vite und TypeScript, Fastify, Drizzle. Der Auftraggeber hat die Wahl der Technik freigegeben (TECHNICAL.md, Abschnitt 1).
- **Musikquellen:** YouTube und Spotify. Spotify nur als Metadatenquelle, Wiedergabe über YouTube. Das YouTube-Risiko bleibt als Hinweis in Abschnitt 3.
- **Dashboard-Live-Aktionen:** interne HTTP-API des Bots (`BOT_INTERNAL_SECRET`, nur im Docker-Netz). Begründung: direkte Antwort mit Erfolg oder Fehler, kein Umweg über die Datenbank, einfach zu testen. Live-Anzeigen per SSE oder WebSocket zum Browser. Verworfen: PostgreSQL LISTEN/NOTIFY, weil keine Antwort zurückkommt und Nachrichten bei einem Neustart des Bots verloren gehen.
- **Aufbewahrung:** kein automatisches Löschen. Logs, Transkripte und Ereignisse werden nur von Hand im Dashboard gelöscht (je Typ, Zeitraum, Nutzer). Abschnitt 11.
- **Redirect (entschieden, 2026-12-19):** Die Redirect-URL ist immer `<PUBLIC_URL>/auth/callback`, vom Benutzer im Developer Portal eingetragen. Sie wird nicht aus der Anfrage gebildet.
- **Konfiguration per Slash-Commands (entschieden, 2026-12-19):** Alles, was im Dashboard einstellbar ist, auch per `/einstellungen` im Discord. Beide Wege schreiben in dieselbe Datenbank (Abschnitt 9).
- **Rollen automatisch anlegen (entschieden, 2026-12-19):** Der Bot legt „zd-c bot verwaltung“ an, sobald er zu einem Server hinzugefügt wird (Abschnitt 10).

### Noch offen

- Keine.
