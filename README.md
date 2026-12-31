# Zählerbuch

Zählerstände für Heizung und Wasser mit iPhone, iPad oder Android-Handy fotografieren, ablesen lassen und auswerten.

- Alle Daten bleiben auf dem Gerät. Die App sendet nichts, auch keine Fotos.
- Ziffern und Gerätenummern lesen kleine neuronale Netze direkt auf dem Gerät. Das Netz für Gerätenummern wurde nur mit künstlich erzeugten Bildern trainiert.
- Nach dem ersten Öffnen startet die App auch ohne Internet.
- Dieses Repository enthält nur das Programm, keine Zählerstände.

## Installieren

**iPhone und iPad:** Adresse in Safari öffnen, „Teilen“, dann „Zum Home-Bildschirm“. Ab jetzt nur noch über das Symbol öffnen.

**Android:** Adresse in Chrome öffnen und „Installieren“ antippen, oder im Menü „App installieren“.

Danach die Kamera auf jedes Gerät halten. Die App liest Art, Gerätenummer und Stand im laufenden Bild, bei Heizkostenverteilern auch den Wert „A“ (Endstand des Vorjahres). Du wählst den Raum. Ein Einzelfoto geht weiterhin. Werte aus den Vorjahren trägst du unter „Mehr“ ein.

Regelmäßig unter „Mehr“ eine Sicherung speichern, zum Beispiel in iCloud Drive oder einem anderen Cloud-Speicher.

## Entwickeln

Der Quelltext liegt in `quelle/`. `python3 bauen.py` erzeugt daraus die Dateien im Hauptordner, die GitHub Pages ausliefert.

Lizenzen der verwendeten Teile: [LIZENZEN.txt](LIZENZEN.txt)
