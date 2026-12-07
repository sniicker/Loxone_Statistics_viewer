# Bitfux CSV-Statistikviewer

Der Bitfux CSV-Statistikviewer zeigt exportierte Loxone-Statistiken als interaktive Zeitdiagramme. Wenn dir nach dem Update auf Loxone App v17 die bisherige Statistikansicht fehlt, kannst du deine aufgezeichneten Messwerte als CSV aus Loxone Config exportieren und unter Windows im Viewer auswerten.

![Übersicht des Viewers mit Messreihen, Zeitdiagramm und Kennzahlen](docs/screenshots/uebersicht.png)

*Ansicht mit fiktiven Beispieldaten.*

## Loxone-Statistiken exportieren

1. Wähle in **Loxone Config** den **Miniserver** im Peripheriebaum und klicke auf **Statistiken laden**.
2. Wähle das Startdatum und klicke auf **Laden**.
3. Markiere die gewünschten Statistiken und exportiere sie als **CSV-Dateien**.

[Offizielle Loxone-Dokumentation zum Statistikexport](https://www.loxone.com/dede/kb/statistiken/)

## Viewer starten und CSV importieren

1. Lade die EXE aus dem [aktuellen GitHub-Release](https://github.com/sniicker/Loxone_Statistics_viewer/releases/latest) herunter und starte sie unter Windows. Die Oberfläche öffnet sich im Standardbrowser.
2. Klicke auf **CSV-Dateien importieren** und wähle eine oder mehrere exportierte Dateien. Du kannst sie auch direkt auf die Importfläche ziehen.
3. Unter **Messreihen** bestimmst du mit den Häkchen, welche Kurven sichtbar sind. Über das Farbfeld änderst du die Kurvenfarbe, über das Stiftsymbol den Anzeigenamen.

## Messwerte auswerten

| Funktion | Bedienung |
| --- | --- |
| Zeitraum genau wählen | Trage **Von** und **Bis** ein und klicke auf **Anwenden**. Mit **Gesamter Zeitraum** setzt du den Ausschnitt zurück. |
| Zoomen und verschieben | Zoome mit dem Mausrad oder den Tasten **+** und **−** im Diagramm. Ziehe mit der Maus einen Zeitbereich auf. Mit **Umschalt + Ziehen** oder dem Regler unter dem Diagramm verschiebst du einen vergrößerten Ausschnitt. |
| Werte ablesen | Fahre mit der Maus über das Diagramm. Die Tabelle darunter zeigt Minimum, Maximum, Median und Anzahl der Messpunkte für die eingeblendeten Reihen im sichtbaren Zeitraum. |
| Y-Achsen einstellen | Wähle eine Einheit und platziere ihre Skala **links** oder **rechts**. Die Skala passt sich **dynamisch** an. Für eine feste Skala wähle **Fest**, gib Minimum und Maximum ein und klicke auf **Grenzen speichern**. |
| Ansichten vergleichen | Klicke auf **Weiteren Tab öffnen**. Jeder Viewer-Tab hat eigene Importe und Einstellungen. |

![Vergrößerter Zeitbereich mit eingeblendeten Messwerten und fester Y-Achse](docs/screenshots/detailansicht.png)

*Detailansicht mit fiktiven Beispieldaten.*

## Lokaler Speicher

Der Viewer speichert importierte Messreihen und Ansichtseinstellungen auf deinem PC und lädt sie beim nächsten Start wieder. **Speicherort öffnen** zeigt den lokalen Ordner im Windows-Explorer. Mit **Importe entfernen** löschst du die Messreihen aus der aktuellen Ansicht.

Mit **App beenden** schließt du die Windows-Anwendung. Wenn du den letzten Viewer-Tab im Browser schließt, beendet sich die Anwendung nach etwa fünf Sekunden automatisch.

## Lizenz

Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Für das [Bitfux-Logo und die App-Icons](LOGO-LICENSE.md) gilt eine gesonderte Nutzungserlaubnis.
