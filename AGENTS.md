# zd-c bot – Anleitung für KI-Assistenten

Diese Datei gilt für jede KI, die an diesem Projekt weiterarbeitet (`CLAUDE.md` verweist nur hierher). Sie ist die maßgebliche Quelle für Anforderungen, Regeln und Testablauf; halte sie bei jeder Änderung aktuell.

## Einstieg in eine neue Sitzung

1. Diese Datei ganz lesen, danach bei Bedarf [CONCEPT.md](CONCEPT.md) und [TECHNICAL.md](TECHNICAL.md).
2. `git status -sb`, `git log --oneline -5` und `git branch -a` prüfen: Es kann unfertige Arbeit oder ein offener Feature-Branch existieren.
3. Die Punkte unter „Offene Punkte“ am Ende kennen, bevor du dort etwas änderst oder neu erfindest.
4. Vor dem Abschluss einer Änderung: Tests laufen lassen (siehe „Testen“) und Doku mitpflegen. Ergebnisse ehrlich berichten, auch Fehlschläge und Nicht-Getestetes.

Kurzbeschreibung: _noch festzulegen_ (Zweck des Bots, Plattform, Zielgruppe).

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

_Noch festzulegen._ (Sprache, Framework, Datenbank, Betrieb, z. B. Docker Compose.)

## Fallstricke

_Noch keine._ Hier eintragen, was schon einmal schiefging, damit es nicht zweimal passiert.

## Testen

_Noch festzulegen._ (Befehle für Tests, Lint und Build.)

## Anforderungen

_Noch keine._ Entscheidungen des Auftraggebers mit Datum festhalten.

## Offene Punkte

- Zweck, Stack und Betrieb des Bots festlegen.
