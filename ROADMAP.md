# Roadmap

Status: ✅ erledigt · ⬜ offen · ⏸ zurückgestellt · ✖ gestrichen

## 1. Grundlagen reparieren

Muss vor fortsetzbaren Uploads erledigt sein, weil Resume darauf aufbaut.

- ✅ **Chunk-Reihenfolge prüft der Server.** Ein Chunk wird nur gespeichert, wenn sein Start-Offset der bereits gespeicherten Byte-Zahl entspricht. Sonst antwortet der Server mit `409 { offset }`, und der Client macht dort weiter. Ein Retry nach verlorener Antwort hängt dadurch keinen Chunk mehr doppelt an.
  - Client: `UploadService.sendChunkedFile()` folgt dem `offset` aus der Antwort. Backends ohne `offset` funktionieren wie bisher.
  - Laravel-Beispiel und Vite-Mock (`lost_rate`, `fail_rate`) sind umgesetzt.
  - Anfragen desselben Uploads laufen im Laravel-Beispiel per `Cache::lock()` nacheinander.
- ✅ **Eindeutige `upload_id` statt Dateiname.** Chunks landen in `{upload_id}.part`. Gleichnamige parallele Uploads vermischen sich nicht mehr.
- ✅ **Prüfsumme (SHA-256).** Option `checksum` / `data-checksum`. Der Client schickt pro Chunk bzw. Datei `checksum` und `checksum_algorithm`. Bei Abweichung antwortet der Server mit `422`, der Chunk wird erneut gesendet.
- ✅ **`maxConcurrentUploads` durchsetzen.** `UploadService.upload()` startet nur so viele Dateien, wie Plätze frei sind. Weitere warten mit Status `waiting` und rücken nach, sobald ein Upload fertig, fehlgeschlagen oder gelöscht ist.
- ✅ **Retry mit Backoff.** Option `retryDelays` (Standard `[1000, 3000, 10000]`, `data-retry-delays`). Wiederholt werden nur Netzwerkfehler, `408`, `429`, `460` (Prüfsumme) und `5xx`. Andere `4xx` wie `422` führen sofort zum Fehler. Eine Prüfsummen-Abweichung meldet der Server jetzt mit `460` statt `422`, wie bei tus.
- ✅ **Laufende Uploads abbrechen.** Der Store merkt sich pro Datei den laufenden Request und den Retry-Timer. Beim Löschen (auch beim Ersetzen im Einzeldatei-Modus) wird beides abgebrochen, danach wird kein Chunk mehr gesendet. Die bis dahin hochgeladene `.part`-Datei bleibt auf dem Server liegen (siehe Aufräumen in Abschnitt 2).
- ✅ **`Content-Range` standardkonform** (Breaking Change, Version 1.0): `bytes <erstes>-<letztes Byte>/<Größe>`, Chunks genau `chunkSize` groß. Leere Dateien werden nicht mehr gechunkt (sie blieben vorher für immer auf „wird hochgeladen“). Vorher: Das Ende des letzten Chunks ist aktuell `size` statt `size - 1`, außerdem sind Chunks 1 Byte größer als `chunkSize`. Alte Backends erkennen das Upload-Ende an `end === total`. Das neue Laravel-Beispiel wertet nur `start` und `total` aus und ist von der Änderung nicht betroffen.
- ✅ **Laravel: Validierung gechunkter Uploads repariert.** Die Regel `mimes` lehnte jeden Chunk außer dem ersten ab, weil der Typ eines Dateiteils nicht erkannt werden kann. Jetzt: Endung und Gesamtgröße pro Chunk, Inhaltstyp der fertigen Datei. Die Maximalgröße kommt vom Server, nicht mehr aus dem vom Client gesendeten `max_file_size`.
- ✅ **Laravel: effizientes Anhängen** auf der lokalen Disk per `file_put_contents(..., FILE_APPEND)`. Vorher: `Storage::append()` liest die ganze `.part`-Datei bei jedem Chunk ein, der Aufwand steigt also quadratisch mit der Dateigröße. Für die lokale Disk mit `fopen(..., 'ab')` anhängen.
- ✅ **Prüfsumme der ganzen Datei bei großen Dateien:** Ab 32 MB inkrementeller SHA-256 (`src/helpers/Sha256.ts`), gelesen in Teilen von 4 MB. Vorher: Web Crypto kann nicht streamen. Ein inkrementeller Hash (z. B. eigene SHA-256-Implementierung) würde den Speicherbedarf bei nicht gechunkten Uploads begrenzen.

## 2. Fortsetzbare Uploads (Resume / Pause)

Variante A: eigenes Protokoll, angelehnt an tus.

- ✅ **Pausieren und Fortsetzen.** Option `resumable` / `data-resumable`. Gechunkte Uploads bekommen Buttons für Pausieren und Fortsetzen (Liste und Galerie). Neuer Status `paused`. Eine pausierte Datei gibt ihren Upload-Platz frei. Beim Fortsetzen wird sie wieder eingereiht und macht beim Offset des Servers weiter.
- ✅ **Fortsetzen nach Reload.** Die `upload_id` wird 24 Stunden in `localStorage` gespeichert (Schlüssel: Upload-URL, Name, Größe, `lastModified`). Wird dieselbe Datei erneut ausgewählt, läuft der Upload weiter. Nach Abschluss oder Löschen wird der Eintrag entfernt. Wird dieselbe Datei in einer Instanz doppelt hinzugefügt, bekommt die zweite eine eigene ID.
- ✅ **`statusUrl` (optional).** `GET …/{{uploadId}}` liefert `{ offset }`, damit beim Fortsetzen nach einem Reload kein Chunk umsonst gesendet wird. Ohne `statusUrl` greift der 409-Mechanismus.
- ✅ **Aufräumen** im Laravel-Beispiel: `cleanupStaleUploads()` löscht alte `.part`/`.done`-Dateien, aufgerufen z. B. stündlich per Scheduler. `.done` enthält jetzt JSON (Dateiname und Größe).
- ✅ „Wird fortgesetzt …“ während der Status-Abfrage (Flag `fileItem.resuming`, der Status bleibt `uploading`).
- ✅ Auch Uploads in einem Stück lassen sich pausieren, beim Fortsetzen beginnen sie von vorn.
- ✅ **Pause-Schutz:** Gechunkte Uploads lassen sich erst pausieren, wenn eine Antwort des Backends einen `offset` enthielt. Ein Backend ohne Offset-Prüfung würde einen beim Pausieren abgebrochenen Chunk sonst doppelt speichern.
- ✅ `filesUploaded` feuert erst, wenn keine Datei mehr hochlädt, wartet oder pausiert ist.
- ⏸ Zurückgestellt: `protocol: 'tus'` (Variante B) für vorhandene tus-Server.

## 3. Robustheit

- ✅ **Automatisch pausieren bei Verbindungsverlust.** Option `pauseWhenOffline` (Standard `true`). Beim `offline`-Event werden laufende Uploads pausiert („Keine Verbindung, wird automatisch fortgesetzt“), wartende starten nicht. Scheitert eine Anfrage, während der Browser offline meldet, wird pausiert statt einen Retry zu verbrauchen. Beim `online`-Event geht es automatisch weiter: Chunks ab dem Offset, Uploads in einem Stück von vorn.
- ✅ **Button „Erneut versuchen“** für Dateien, deren Upload endgültig fehlgeschlagen ist (`retryable`). Gechunkte Uploads machen beim Offset des Servers weiter. Fehlerhafte Dateien zeigen in der Listenansicht jetzt auch den Löschen-Button, vorher waren sie dort nicht entfernbar.
- ✅ **Retry auch für Uploads in einem Stück.** Neue Option `retries` (Standard 3) für alle Uploads, `chunkRetries` bleibt als Alias. Dieselben Regeln und Wartezeiten wie bei Chunks.
- ✅ **Warnung beim Verlassen der Seite.** Option `warnOnLeave` (Standard `true`). Gilt für laufende, wartende und wegen Verbindungsverlust pausierte Uploads. Vom Nutzer pausierte Uploads lösen keine Warnung aus.
- ✅ Kein „Uncaught (in promise)“ mehr in der Konsole bei fehlgeschlagenen, abgebrochenen oder pausierten Uploads in einem Stück.
- ✅ Fehlermeldung des Servers anzeigen (siehe Abschnitt 6).
- ✅ `destroy()`: bricht Uploads ab, entfernt alle Listener (auch an `window` und `document`) und setzt das ursprüngliche Input-Element wieder ein.

## 4. Nutzererlebnis

- ✅ **Geschwindigkeit und Restzeit** pro Datei („Wird hochgeladen (45%) · 2,3 MB/s · noch 1:20“), gemessen über die letzten 5 Sekunden. Option `showTransferStats` (Standard `true`). Gechunkte Uploads melden jetzt auch Fortschritt innerhalb eines Chunks, Fortschritts-Updates sind auf 200 ms pro Datei gedrosselt.
- ✅ **Gesamtfortschritt** über alle Dateien eines Upload-Durchgangs als Balken über der Liste („2 von 5 Dateien hochgeladen · 62% · 4,1 MB/s · noch 0:45“). Option `showTotalProgress` (Standard `true`), neues Event `totalProgress`.
- ✅ **Einfügen aus der Zwischenablage.** Option `paste`: `'dropzone'` (Standard, wenn die Dropzone fokussiert ist), `'document'` (überall außer in Textfeldern) oder `false`. Eingefügte Bilder heißen `paste-JJJJMMTT-HHMMSS.png`.
- ✅ **Ordner per Drag & Drop**, inklusive Unterordnern. Versteckte Dateien (z. B. `.DS_Store`) werden übersprungen.
- ✅ **`maxFiles`** (`data-max-files`). Zählt vorgeladene, hochgeladene und laufende Dateien. Weitere Dateien erscheinen mit Fehlermeldung, auch wenn mehrere Auswahlen gleichzeitig eintreffen. Das Limit steht im Hinweistext der Dropzone.
- ✅ Hinzufügen per Auswahl, Drop und Einfügen läuft über `FileService.addFiles()`. Dateien erscheinen in der gewählten Reihenfolge, vorher bestimmte die Ladezeit der Vorschaubilder die Reihenfolge.
- ✅ Die Dropzone ist per Tastatur bedienbar (Tab, Enter/Leertaste) und hat einen sichtbaren Fokus-Rahmen.
- ✅ Das Datei-Input wird nach der Auswahl geleert. Dieselbe Datei lässt sich so erneut auswählen (z. B. nach dem Löschen), und die Dateien werden beim Absenden des Formulars nicht noch einmal mitgeschickt.
- ✅ Ungültige Dateien aus Ordnern werden in einem Hinweis zusammengefasst („3 Dateien aus dem Ordner wurden übersprungen“, mit aufklappbarer Liste), Event `filesSkipped`.
- ✅ Die Dropzone wird gesperrt, solange `maxFiles` erreicht ist (Klick, Tastatur, Drop und Einfügen).

## 5. Bilder

- ✅ Option `removeGpsData`: GPS aus EXIF und XMP von JPEGs entfernen, ohne neu zu kodieren. Bilddaten und übrige Metadaten bleiben unverändert, das Ergebnis ist reproduzierbar (Fortsetzen nach Reload bleibt möglich). Kann eine Datei nicht sicher verarbeitet werden, wird sie nicht hochgeladen.
- ⏸ **Zurückgestellt: Bilder im Browser verkleinern.** huply lädt Originale hoch, verkleinert wird auf dem Server. Gründe: Das Original geht verloren, JPEG wird ein zweites Mal komprimiert, Metadaten und Farbprofil gehen verloren, HEIC wird nicht überall unterstützt, und es kollidiert mit dem Fortsetzen nach Reload (die verkleinerten Bytes sind nicht garantiert identisch). Falls es später kommt: nur als ausdrücklich eingeschaltete Option, nur für Bilder über einer Grenze und nicht zusammen mit `resumable`.
- ✖ **Gestrichen: EXIF-Ausrichtung im Browser.** Browser zeigen Originale selbst richtig gedreht an. Relevant ist die Ausrichtung nur beim Verkleinern auf dem Server (z. B. Intervention Image `orientate()`).

## 6. Integration

- ✅ **Events** `uploadProgress`, `uploadPaused` (mit `pausedReason`), `uploadResumed` und `uploadError`. Neues Feld `fileItem.error = { reason, status?, message? }` mit den Gründen `validation`, `rejected`, `transform`, `network`, `checksum`, `http` und `read`.
- ✅ **Hook `beforeUpload(fileItem, request)`**, auch `async`. Setzt Formularfelder und Header für alle Anfragen einer Datei, oder lehnt die Datei ab (`false` oder `throw new Error('Meldung')`). Läuft einmal pro Datei, auch über Pause, Unterbrechung und Retry hinweg.
- ✅ **Hook `transformFile(file, fileItem)`**, auch `async`. Ersetzt die Datei vor dem Upload, `maxFileSize` wird am Ergebnis erneut geprüft. Transformierte Dateien werden nach einem Reload nicht fortgesetzt, weil die Bytes jedes Mal anders sein können.
- ✅ **Fehlermeldung des Servers anzeigen** (aus Abschnitt 3): `message` aus `4xx`-Antworten erscheint an der Datei. Bei `5xx` nicht, weil diese Meldungen interne Details enthalten können.
- ✅ **Sicherheit:** Fehlermeldungen und Dateinamen werden in der Einzeldatei-Dropzone als Text gesetzt statt per `innerHTML`. Vorher konnte ein Dateiname mit HTML (z. B. über `preloadedFiles` aus der Datenbank) Code in die Seite einschleusen.
- ⏸ **Zurückgestellt: direkte Uploads zu S3/R2** per Presigned URLs (S3 Multipart). Braucht Backend-Endpunkte zum Signieren und eine CORS-Regel am Bucket. Mit `beforeUpload` und `transformFile` gibt es jetzt Ansatzpunkte, ein eigener Adapter wäre trotzdem nötig.
- ⏸ **Zurückgestellt: parallele Chunks einer Datei.** Das Protokoll bleibt sequentiell mit Offset-Prüfung. Parallelität gibt es über mehrere Dateien gleichzeitig (`maxConcurrentUploads`).

## 7. Tests und Release

- ✅ **E2E-Tests** mit Playwright (Chromium) gegen das Mock-Backend aus `vite.config.js`: `e2e/*.spec.ts`, Testseite `e2e/fixture.html`, 29 Fälle. Das Mock-Backend kann Fehler gezielt auslösen (`fail_first`, `lose_at`, `corrupt_at`, `legacy`) und hat Debug-Endpunkte für gespeicherte Dateien und empfangene Requests. Abgedeckt:
  - Upload in einem Stück und gechunkt, `Content-Range`, eine `upload_id` pro Datei, Inhalt per SHA-256 verglichen
  - Retry mit Wartezeiten, kein automatischer Retry bei 422, Retry-Button, verlorene Antwort (409 und Weiterlaufen am richtigen Offset)
  - Prüfsumme (460 bei Abweichung)
  - Pausieren und Fortsetzen (Liste und Galerie), Fortsetzen nach Reload mit und ohne `statusUrl`, kein Pausieren ohne Offset-Prüfung, Pausieren von Uploads in einem Stück
  - Offline/online, Warnung beim Verlassen der Seite (mit und ohne `warnOnLeave`)
  - `maxConcurrentUploads`, `maxFiles` mit gesperrter Dropzone, Löschen während des Uploads, ungültiger Dateityp
  - Drop, Einfügen (Dropzone und Dokument, nicht in Textfeldern), Tastatur
  - Geschwindigkeit, Gesamtfortschritt, Hooks, Events, Fehlermeldungen des Servers (4xx sichtbar, 5xx nicht)
  - XSS über Dateinamen (Liste und Einzeldatei-Modus), Einzeldatei-Modus mit kleinem Theme
  - `removeGpsData` (GPS weg, Bilddaten byte-gleich), `destroy()`
- ✅ **Tests vor jedem Release.** `npm test` läuft lokal über den `preversion`-Hook (Lint, Build mit Typecheck, E2E) vor jedem `npm run release-*` und im Workflow `publish.yml` vor `npm publish`. Bei Fehlern wird nichts veröffentlicht, die Testergebnisse werden als Artefakt hochgeladen.
- ⬜ **Noch nicht per E2E abgedeckt:** Drop von Ordnern und die Zusammenfassung übersprungener Dateien (Browser lassen sich keine Ordner per Skript unterschieben; die Logik ist per Node-Skript getestet), Sortieren per Drag & Drop, Firefox und Safari (nur Chromium installiert).
- ⬜ Optional: dieselben Tests bei jedem Push und Pull Request (eigener Workflow).

## 8. Abhängigkeiten

- ✅ Geprüft am 18.12.2026. huply hat keine Laufzeit-Abhängigkeiten, alle Pakete sind Entwicklungswerkzeuge.
- ✅ `npm audit`: 17 Sicherheitslücken (2 kritisch, u. a. Vite-Dev-Server: Path Traversal, Datei-Lesen über WebSocket) durch Updates innerhalb der erlaubten Versionen behoben, jetzt 0.
- ✅ TypeScript 4.9 → 5.9 (neuer geht nicht: `@typescript-eslint/parser` unterstützt TypeScript nur bis < 6.1).
- ✅ Workflow: die archivierte Action `marvinpinto/action-automatic-releases` durch `gh release create` ersetzt (sie lud außerdem die nicht vorhandenen `LICENSE.txt` und `*.jar` hoch).
- ⬜ Später: Vite 8 (Rolldown statt Rollup), Sass 2, `vite-plugin-eslint2` 6, TypeScript 6+ sobald typescript-eslint es unterstützt. Jeweils Build und E2E-Tests prüfen.
