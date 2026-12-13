# Rechnungsblock – Desktop-Programm

Rechnungen und Kostenvoranschläge für Handwerksbetriebe. Läuft als eigenes Programm unter Windows und macOS, ohne Browser und ohne Anmeldung.

## Wo liegen die Daten?

Beim ersten Start wählt man einen Ordner, z. B. OneDrive. Darin legt das Programm `Rechnungsblock` an:

| Ordner | Inhalt |
|---|---|
| `daten` | Kunden, Leistungen, Vorlage, Rechnungsverzeichnis (JSON-Dateien) |
| `Rechnungen/2026` | jede abgeschlossene Rechnung als PDF (und Word, falls erstellt) |
| `Kostenvoranschläge/2026` | jeder abgeschlossene Kostenvoranschlag |
| `Sicherungen` | tägliche Sicherung und Sicherung vor/nach jedem Update (die letzten 30) |

Liegt der Ordner in OneDrive, Dropbox oder iCloud, ist alles automatisch in der Cloud gesichert.
Den Ordner kann man später unter **Archiv & Sicherung → Ordner ändern** wechseln.

**Wichtig:** Das Programm nicht auf zwei Computern gleichzeitig geöffnet haben. Es warnt, falls das passiert.

---

## Einmalige Einrichtung (ca. 30 Minuten)

### 1. GitHub-Konto und Projekt anlegen
1. Auf https://github.com ein kostenloses Konto anlegen.
2. Oben rechts **+ → New repository**.
   - Name: `rechnungsblock`
   - Sichtbarkeit: **Public** (nötig, damit die Updates ohne Passwort abgerufen werden können; es liegt nur der Programmcode dort, **nie** Kundendaten).
   - **Create repository**.

### 2. Dateien hochladen – am einfachsten mit GitHub Desktop
1. **GitHub Desktop** installieren: https://desktop.github.com und mit dem Konto anmelden.
2. **File → Clone repository** → `rechnungsblock` → einen Ordner auf dem Mac wählen.
3. Den Inhalt dieses ZIP-Archivs in diesen Ordner kopieren (auch den versteckten Ordner `.github` – im Finder mit `Cmd + Shift + .` sichtbar machen).
4. In GitHub Desktop unten links eine Beschreibung eingeben (z. B. „Version 1.0.0“) → **Commit to main** → oben **Push origin**.

### 3. Erste Version bauen
1. Auf GitHub im Projekt den Reiter **Actions** öffnen (beim ersten Mal ggf. bestätigen, dass Workflows erlaubt sind).
2. Links **Neue Version veröffentlichen** → rechts **Run workflow** → **Run workflow**.
3. Nach ca. 10–15 Minuten erscheint unter **Releases** (rechte Seite der Projektseite) die Version 1.0.0 mit:
   - `Rechnungsblock-Setup-1.0.0.exe` – für Windows
   - `Rechnungsblock-1.0.0.dmg` – für Mac

### 4. Beim Vater installieren (Windows)
1. `Rechnungsblock-Setup-1.0.0.exe` herunterladen und starten.
2. Windows zeigt „Der Computer wurde durch Windows geschützt“ → **Weitere Informationen → Trotzdem ausführen**. (Das kommt, weil das Programm nicht kostenpflichtig signiert ist. Nur beim ersten Mal.)
3. Beim ersten Start **OneDrive** als Datenordner wählen.
4. Unter **Firma** die echten Daten eintragen, unter **Leistungen** den Katalog anlegen – fertig.

Auf dem Mac: `.dmg` öffnen, Programm in „Programme“ ziehen, beim ersten Start **Rechtsklick → Öffnen** (wegen fehlender Apple-Signatur).

---

## Ein Update veröffentlichen

1. Änderungen am Programm vornehmen (z. B. mit Claude) und die Dateien im Projektordner ersetzen.
2. In `package.json` die Versionsnummer erhöhen, z. B. `"version": "1.0.0"` → `"version": "1.0.1"`.
   Die Nummer muss **immer größer** werden.
3. In GitHub Desktop **Commit** und **Push**.
4. Auf GitHub **Actions → Neue Version veröffentlichen → Run workflow**.

Was dann beim Vater passiert:
- **Windows:** Beim nächsten Start lädt das Programm das Update im Hintergrund und zeigt
  „Version 1.0.1 ist bereit – Jetzt neu starten und aktualisieren“. Ein Klick genügt.
  Vorher wird automatisch eine Sicherung angelegt.
- **Mac:** Das Programm zeigt „Version 1.0.1 ist verfügbar – Herunterladen“ und öffnet die Download-Seite.
  (Automatisches Installieren am Mac erfordert eine Apple-Signatur für 99 $/Jahr.)

Seine Daten bleiben bei jedem Update unverändert im Datenordner. Ältere Datenformate wandelt das Programm beim Start automatisch um.

---

## Selbst testen auf dem Mac (ohne GitHub)

1. **Node.js** (LTS) installieren: https://nodejs.org
2. Terminal öffnen, in den Projektordner wechseln und einmalig `npm install` ausführen.
3. `npm start` startet das Programm direkt.
4. `npm run build:mac` baut eine `.dmg` im Ordner `dist`.

Tipp: Zum Testen einen eigenen Testordner als Datenordner wählen, nicht den echten des Vaters.

---

## Regeln für Updates (damit nichts kaputtgeht)

- Gespeicherte Felder werden **nie umbenannt oder gelöscht**, nur ergänzt. Neue Felder bekommen beim Laden einen Standardwert.
- Abgeschlossene Rechnungen speichern ihre Daten vom Zeitpunkt der Erstellung und werden durch Updates **nie** verändert.
- Vor jeder Veröffentlichung das Programm einmal mit `npm start` und Testdaten durchklicken.
- Geht doch etwas schief: Im Ordner `Sicherungen` liegt der Stand vor dem Update. Unter **Archiv & Sicherung → Sicherung einspielen** lässt er sich zurückholen.

## Aufbau des Projekts

| Datei | Zweck |
|---|---|
| `app/index.html` | die komplette Oberfläche (identisch mit der Web-Version) |
| `app/vendor/` | PDF- und Word-Bausteine (offline) |
| `main.js` | Programmstart, Datenordner, Ablage, Sicherungen, Updates |
| `preload.js` | sichere Verbindung zwischen Oberfläche und `main.js` |
| `.github/workflows/release.yml` | baut die Installer auf GitHub |
| `build/icon.png` | Programmsymbol |
