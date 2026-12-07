# Bitfux CSV-Statistikviewer für Loxone

Zeige und vergleiche Loxone-Statistiken aus CSV-Dateien lokal unter Windows und macOS. Der Viewer stellt deine Messwerte als interaktive Zeitdiagramme dar. Wenn dir nach dem Update auf Loxone App v17 die bisherige Statistikansicht fehlt, kannst du die aufgezeichneten Werte aus Loxone Config exportieren und im Viewer öffnen.

## Download

- [Windows – EXE herunterladen](https://github.com/sniicker/Loxone_Statistics_viewer/releases/latest/download/Bitfux_CSV-Statistikviewer.exe)
- [macOS – Universal-App als ZIP herunterladen](https://github.com/sniicker/Loxone_Statistics_viewer/releases/latest/download/Bitfux_CSV-Statistikviewer_macOS-universal.zip) (macOS 14 oder neuer, Apple-Chip und Intel)

![Übersicht des Viewers mit Messreihen, Zeitdiagramm und Kennzahlen](docs/screenshots/uebersicht.png)

*Ansicht mit fiktiven Beispieldaten.*

## Loxone-Statistiken exportieren

1. Wähle in **Loxone Config** den **Miniserver** im Peripheriebaum und klicke auf **Statistiken laden**.
2. Wähle das Startdatum und klicke auf **Laden**.
3. Markiere die gewünschten Statistiken und exportiere sie als **CSV-Dateien**.

[Offizielle Loxone-Dokumentation zum Statistikexport](https://www.loxone.com/dede/kb/statistiken/)

## Viewer starten und CSV importieren

1. Starte unter Windows die EXE. Entpacke unter macOS das ZIP und öffne die App im Finder. Die Oberfläche öffnet sich im Standardbrowser.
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

## macOS

**Speicherort öffnen** zeigt die lokalen Daten unter `~/Library/Application Support/Bitfux CSV-Statistikviewer` im Finder.

Auf einem Mac mit .NET 10 SDK, Xcode Command Line Tools und Python 3 erstellt `bash build-macos.sh` das ZIP mit der App unter `outputs/macos`. Der Build ist ad hoc signiert. Für die öffentliche Verteilung ohne die entsprechende Gatekeeper-Warnung sind eine Developer-ID-Signatur und Apple-Notarisierung erforderlich.

## Lizenz

Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Für das [Bitfux-Logo und die App-Icons](LOGO-LICENSE.md) gilt eine gesonderte Nutzungserlaubnis.
