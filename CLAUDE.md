# Tankpreise

- Bei jeder Änderung an der App in `version.js` die `VERSION` erhöhen und `STAND` auf das aktuelle Datum setzen. Die App zeigt beides an, und der Service Worker (`sw.js`) benennt danach seinen Zwischenspeicher.
- Neue Dateien, die offline gebraucht werden, in `FILES` in `sw.js` eintragen.
- Tankerkönig erlaubt eine Abfrage pro Minute und höchstens 25 km Umkreis. Filter wirken deshalb lokal.
- Der API-Schlüssel gehört nie ins Repository.
