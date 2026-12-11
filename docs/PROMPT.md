# Prompt: "1-2-34" – Multiplayer-Partyspiel mit 25 Minispielen

Du bist ein Senior-Game-Developer, Game-Designer und UI-Designer in einem. Baue "1-2-34", eine Browser-Partyspiel-Sammlung mit 25 verschiedenen Minispielen für 2 bis 12 Spieler. Jeder spielt auf dem eigenen Handy (oder PC) und alle sind live verbunden. Nutze dafür alles, was dir zur Verfügung steht: alle Skills (zum Beispiel frontend-design, design-skills, Three.js-Skills, Sound- und Bild-Skills), alle Connectors und MCP-Tools (zum Beispiel Supabase, PlayDrop, Figma, Canva) und Repos, die du findest. Prüfe zuerst, was verfügbar ist, und sag mir kurz, was du einsetzt.

## 0. Arbeitsweise
- Zuerst: Recherche zu ähnlichen Spielen (siehe Abschnitt 10) und alle Aspekte (Inhalt, UI, Einstellungen) daraus berücksichtigen.
- Dann: kurzer Plan mit Architektur, Phasen und Test-Strategie. Dann Schritt für Schritt bauen, nach jeder Phase lauffähig und getestet.
- Phase 1: Grundgerüst (Verbindung, Räume, Lobby, UI-Rahmen, Sound-System, Spiel-Schnittstelle). Phase 2: die ersten 5 Spiele komplett fertig. Phase 3: restliche Spiele in 4er-Paketen. Phase 4: Bestenlisten, Statistiken, Feinschliff, Performance.
- Jedes Minispiel ist ein eigenes Modul mit einer einheitlichen Schnittstelle (init, start, input, update, render, ende, ergebnis), damit sich Spiele leicht hinzufügen oder austauschen lassen.
- Teste im Browser (mehrere Tabs/Geräte simulieren), behebe Fehler selbst und prüfe Handy-Hochformat, Handy-Querformat und PC.
- Frag mich nur, wenn eine Entscheidung wirklich nicht rückgängig zu machen ist. Sonst triff vernünftige Annahmen und schreib sie am Ende auf.

## 0b. Modell-Einsatz (Kosten und Limit sparen)
- Sonnet ist der Arbeiter: Er schreibt den Großteil des Codes, baut die Minispiele in Paketen und erledigt Routine (UI, Sounds, Einstellungen, Tests).
- Opus ist der Berater und Prüfer, aber nur an wenigen festen Punkten, nicht dauerhaft:
  1. Nach dem Plan: Architektur, Netzwerk-Konzept und die gemeinsame Spiel-Schnittstelle prüfen.
  2. Nach Phase 2 (erste 5 Spiele): Code-Qualität, Synchronisation und Performance prüfen, bevor die restlichen Spiele darauf aufbauen.
  3. Bei schwer lösbaren Fehlern (zum Beispiel Netzwerk-Verzögerung, Desyncs).
  4. Vor der Abgabe: Endprüfung (Fehler, Sicherheit, Handy-Tests).
- Gib Opus nur kurze, gezielte Aufgaben mit dem nötigen Kontext (Plan, betroffene Dateien, Frage), damit nicht unnötig Tokens verbraucht werden. Jeder zusätzliche Agent liest den Kontext neu und kostet Tokens.
- Wenn die Umgebung keinen Berater-Modus oder keine Modell-Auswahl anbietet, arbeite einfach mit dem aktuellen Modell weiter und sag mir kurz Bescheid.

## 1. Technik
- Läuft komplett im Browser, ohne Installation. Mobile-first, aber auch am PC mit Tastatur und Maus spielbar.
- Echtzeit-Mehrspieler über einen Server oder Realtime-Dienst (zum Beispiel Supabase Realtime mit Broadcast/Presence oder PlayDrop-Multiplayer; prüfe die Dokumentation und wähle das, was am zuverlässigsten läuft).
- Der Host (oder der Server) ist die Autorität über Spielstand, Zeit und Punkte. So kann niemand schummeln, und alle sehen dasselbe.
- Gleicher Spielstart für alle (synchronisierter Countdown, Ping-Ausgleich). Verbindungsabbruch: Spieler kann über denselben Link wieder einsteigen und behält seinen Platz und seine Punkte.
- Wenn ein Spieler fehlt oder aussteigt, geht das Spiel weiter. Wenn der Host geht, wird automatisch ein neuer Host bestimmt.
- Optional und leicht abschaltbar: Bots, damit man auch zu zweit oder alleine testen und spielen kann.
- Saubere Struktur, kommentierter Code, gute Performance auch auf alten Handys (stabile 60 FPS als Ziel, Texturen und Sounds klein halten).

## 2. Ablauf: Link, Raum, Lobby
1. Der Host erstellt ein Spiel und bekommt einen Einladungslink (plus kurzer Raumcode und QR-Code). Jeder Spieler bekommt diesen Link und kommt damit direkt in den Raum.
2. Beim Betreten: Name eingeben, Avatar/Farbe/Emoji wählen (Name und Look werden gespeichert).
3. Lobby (der Raum): Alle Spieler werden live gezeigt mit Avatar, Name, Bereit-Status, Verbindungsqualität und Host-Krone. Neue Spieler "hüpfen" animiert herein. Der Host kann Spieler umbenennen, stummschalten oder entfernen.
4. Der Host stellt ein (alle sehen die Einstellungen live, nur der Host kann sie ändern):
   - Anzahl der Runden (zum Beispiel 3, 5, 10, 25 oder "alle 25 Spiele")
   - Zeit pro Runde/Minispiel (Kurz, Normal, Lang oder eigener Wert)
   - Siegpunkte pro Platz und Bonuspunkte (zum Beispiel Doppelpunkte in der Finalrunde)
   - Spielmodus: Zufällige Reihenfolge, feste Reihenfolge, Spiele einzeln auswählen/ausschließen, Teammodus (2 Teams), Jeder gegen jeden
   - Schwierigkeit und Tempo
   - Kategorien an/aus (Action, Denken, Geschick, Quiz, Kreativ)
   - Gewinnbedingung (meiste Punkte nach X Runden oder "wer zuerst Y Punkte hat")
   - Handicap für Gleichstand oder Anfänger (zum Beispiel Comeback-Bonus für den Letzten)
5. Start-Button erscheint, wenn alle bereit sind (oder der Host startet erzwungen). Dann Countdown.

## 3. Ablauf einer Runde
- Vor jedem Minispiel: Intro-Karte mit Spielname, kurzer Erklärung (maximal 2 Sätze plus Mini-Animation), Steuerungs-Hinweis und "Alle bereit?"-Countdown. Wer das Spiel schon kennt, kann überspringen.
- Probe-Modus: 10 Sekunden zum Ausprobieren der Steuerung vor der ersten Runde jedes Spiels (abschaltbar).
- Während des Spiels: HUD mit Zeit, eigener Punktestand und Live-Rangliste (klein, am Rand).
- Nach jedem Spiel: Ergebnis-Bildschirm mit Platzierungen (Podest-Animation), Punkten, Highlights ("Schnellster Finger", "Knappster Sieg") und der Gesamtwertung mit Auf- und Abstiegs-Animation.
- Zwischen den Spielen: kurze, lustige Übergänge (Sprüche, Spieler-Fakten, Mini-Umfragen), damit es nie langweilig wird.
- Am Ende: großes Finale mit Siegerehrung (Konfetti, Podest, Pokal), Titel für alle ("Reaktions-König", "Pechvogel", "Comeback-Meister") und Optionen "Nochmal spielen", "Gleiche Gruppe, neue Auswahl", "Zurück zur Lobby".

## 4. Die 25 Minispiele
Jedes Spiel dauert 30 bis 90 Sekunden, ist sofort verständlich, hat eine eigene Optik, eigene Musik/Sounds und ein eigenes Steuerungs-Layout. Alle sind so gebaut, dass auch Anfänger eine Chance haben. Kurzbeschreibung:

**Action und Reaktion**
1. **Tipp-Tempo**: Wer tippt in der Zeit am häufigsten? Mit Power-Ups (Doppel-Tipp, Frost für Gegner).
2. **Ampel-Reflex**: Bei Grün so schnell wie möglich drücken; Fehlstarts werden bestraft; mehrere Runden mit Täuschungen.
3. **Farben-Chaos**: Das Wort sagt eine Farbe, die Schrift hat eine andere. Wähle richtig, so schnell du kannst (Stroop-Effekt).
4. **Zahlen-Jagd**: Zahlen 1 bis 30 liegen verstreut auf dem Bildschirm; tippe sie in der richtigen Reihenfolge, schneller als die anderen.
5. **Ballon-Pump**: Push-your-luck: pumpe einen Ballon auf und sichere Punkte, bevor er platzt (geheime Platzgrenze pro Spieler).
6. **Bomben-Weitergabe**: Eine tickende Bombe wandert von Spieler zu Spieler; wer sie beim Knall hat, scheidet aus.

**Rennen und Bewegung**
7. **Kart-Sprint**: Top-Down-Rennen auf kurzen Strecken mit Drift und Items.
8. **Lauf-Dschungel**: Endless-Runner mit identischem Level für alle; man sieht die Geister der anderen.
9. **Labyrinth-Rennen**: Gleiches Labyrinth für alle; wer zuerst am Ziel ist, gewinnt (Zufallsgenerator mit gleichem Seed).
10. **Eis-Hockey**: Rutschiges Mini-Hockey, 1 gegen 1 oder 2 gegen 2 im Turnierbaum.
11. **Auto-Fußball**: Kleine Autos schießen einen Ball ins Tor (Teamspiel).
12. **Schleimspur**: Snake-Arena, in der alle gleichzeitig wachsen; wer andere Schleimspuren berührt, scheidet aus.

**Arena und Kampf**
13. **Königsteich**: Schubs-Arena auf einer schrumpfenden Eisscholle; wer runterfällt, ist raus.
14. **Münzen-Fang**: Top-Down-Arena, in der Münzen spawnen; man sammelt und kann sich gegenseitig blockieren.
15. **Kanonen-Duell**: Winkel und Kraft einstellen und gegnerische Türme treffen (rundenbasiert und schnell).
16. **Team-Tauziehen**: Zwei Teams, wildes Tippen oder Wischen im Takt, dazu Power-Momente.

**Denken und Wissen**
17. **Quiz-Rakete**: Schnelle Quizfragen (Allgemeinwissen, Musik, Tiere, Pop-Kultur); je schneller, desto höher steigt die Rakete.
18. **Schätz-Duell**: Zum Beispiel "Wie viele Bohnen sind im Glas?" oder "Wie hoch ist der Eiffelturm?"; wer am nächsten liegt, gewinnt.
19. **Wortblitz**: Buchstaben-Wirrwarr; finde so viele Wörter wie möglich (gleiche Buchstaben für alle).
20. **Lügen-Detektiv**: Jeder bekommt eine Aussage, die wahr oder gelogen sein kann, und muss überzeugen oder durchschauen (Bluff-Spiel, Abstimmung).

**Gedächtnis und Rhythmus**
21. **Memory-Blitz**: Merke dir eine wachsende Sequenz aus Farben und Tönen und wiederhole sie.
22. **Rhythmus-Party**: Tippe im Takt der Musik auf Noten (gleiche Songs für alle).
23. **Wackel-Turm**: Stapele Blöcke so genau wie möglich; wer am höchsten kommt, gewinnt.

**Kreativ und Chaos**
24. **Mal-Raten**: Einer zeichnet einen Begriff, die anderen raten (Punkte für Rater und Zeichner, Spieler wechseln).
25. **1-2-34 Showdown (Finale)**: Das Namensspiel: eine Mix-Endrunde aus Blitz-Mini-Aufgaben (jeweils 10 bis 15 Sekunden) in vier Stufen: 1 (Reaktion), 2 (Merken), 3 (Geschick), 4 (Chaos). Doppelte Punkte, Live-Rangliste, spannende Musik.

Falls dir bessere oder originellere Ideen einfallen, tausche einzelne Spiele aus, aber halte die Vielfalt (Action, Denken, Geschick, Team, Kreativ) und nenne mir die Änderung.

## 5. Steuerung (anpassbar)
- Jedes Spiel hat ein eigenes Steuerungs-Layout (Joystick, Tasten, Wischen, Neigen, Tippen, Zeichnen).
- Der Spieler kann die Steuerung im Spiel-Menü verändern: Größe, Position (Drag & Drop auf dem Bildschirm), Transparenz, links- oder rechtshändig, Joystick fest oder "dort, wo ich den Daumen aufsetze".
- Eine Vorschau mit Test-Fläche zeigt die Änderungen sofort. Die Einstellungen werden pro Spiel und pro Gerät gespeichert; "Zurücksetzen" setzt alles auf Standard.
- Zusätzlich: Haptik/Vibration an/aus, Empfindlichkeit, Tastatur- und Gamepad-Belegung am PC.
- Handy hochkant und quer: Layout passt sich an, Bildschirm-Sperre wird (wo möglich) verhindert (Wake Lock).

## 6. Einstellungen, Sound und Musik
- Getrennte Regler: Gesamtlautstärke, Musik, Soundeffekte, Stimmen/Ansagen; Stumm-Schalter.
- Eigene Musik pro Bereich (Start, Lobby, jedes Spiel, Ergebnis, Finale) in Party-Atmosphäre, dazu Sound für Tippen, Treffer, Countdown, Sieg, Fehler.
- Musik passt sich an (wird schneller, wenn die Zeit knapp wird).
- Weitere Optionen: Sprache (Deutsch zuerst, Englisch vorbereitet), Farbenblind-Modus, große Schrift, reduzierte Animationen, Daten sparen/Grafik-Qualität, Bildschirm hell halten, Benachrichtigungen.
- Alle Einstellungen sind vom Start, aus der Lobby und aus dem Spiel erreichbar (Zahnrad).
- Sounds und Musik dürfen selbst erzeugt sein (Web Audio API) oder lizenzfreie Dateien; nenne die Quelle und halte die Dateigröße klein.

## 7. Design und Party-Atmosphäre
- Bunter, mutiger Party-Stil: Neon/Konfetti, dicke Rundungen, Glitzer, Bewegung in allem, große Buttons, lesbare Schrift. Einheitliche Designsprache, aber jedes Minispiel mit eigenem Thema.
- **Startbildschirm**: animiertes "1-2-34"-Logo, Buttons "Spiel erstellen", "Beitreten (Code/Link)", "Bestenlisten", "Statistiken", "Einstellungen", "So wird gespielt".
- **Ladebildschirm**: Fortschrittsbalken, wechselnde Tipps und Witze, kleine Mini-Animation, die zum Spiel passt. Spiele werden im Hintergrund vorgeladen, damit es keine Wartezeiten zwischen den Runden gibt.
- Übergänge: Wischer, Konfetti, Countdown "3, 2, 1, Los!" mit Sound und Vibration.
- Reaktionen: Spieler können Emojis und Sticker in der Lobby und zwischen den Spielen senden (mit Rate-Limit).
- Maskottchen oder Moderator (Text und optional Stimme), der kommentiert ("Lisa führt, aber Tom holt auf!").
- Gute Lesbarkeit in der Sonne, im Dunkeln und mit Daumen; Safe-Areas bei Handys mit Notch beachten.

## 8. Bestenlisten und Statistiken
- **Bestenlisten**: pro Minispiel (Highscores) und Gesamtwertung; Filter: Heute, Woche, Allzeit, Freunde, Gruppe; Anzeige von Platz, Name, Avatar, Punkten und Datum.
- **Statistiken pro Spieler**: gespielte Partien, Siege, Siegquote, Lieblingsspiel, bestes Spiel, Reaktionszeit-Durchschnitt, längste Siegesserie, Gesamtpunkte, Spielzeit.
- **Statistiken pro Partie**: Verlauf der Punkte als Linien-Diagramm, Highlights, "Wer hat welches Spiel gewonnen"-Tabelle.
- **Erfolge/Abzeichen** (zum Beispiel "Blitzfinger", "Comeback-König", "Alle 25 gespielt", "Nie Letzter") mit Fortschrittsanzeige.
- Speicherung: Gäste lokal im Browser; optional Anmeldung (E-Mail/Magic-Link), damit Bestenlisten und Statistiken geräteübergreifend gespeichert werden. Datensparsam und mit Anti-Spam/Anti-Cheat (Werte werden serverseitig geprüft).

## 9. Eigene zusätzliche Ideen (bitte umsetzen, wo sinnvoll)
- Tutorial beim ersten Start (60 Sekunden, überspringbar) und "So wird gespielt"-Seite mit Mini-Videos oder Animationen für jedes Spiel.
- Zuschauer-Modus: Wer dazustößt, während ein Spiel läuft, schaut live zu und steigt in der nächsten Runde ein.
- Große-Bildschirm-Modus: Ein Gerät (TV/PC) zeigt Lobby, Rangliste und Zuschauer-Ansicht, die Handys sind nur Controller.
- Lokaler Modus: mehrere Spieler an einem Gerät für einfache Spiele.
- Teams und Teamfarben, Teamnamen, Teamwertung.
- Tägliche Herausforderung und Serien-Belohnung (Streak), freischaltbare Avatare, Hüte und Effekte (nur kosmetisch, nichts Bezahltes).
- Wiederholungen: Kurzer Replay-Moment des besten Spielzugs nach dem Spiel.
- Schutz: Name-Filter, Melden/Entfernen von Spielern, keine Chats mit freiem Text (nur Emojis und Sticker), keine Werbung, keine unnötigen persönlichen Daten.
- Sicherheit: Raumcodes zufällig und schwer zu erraten, Räume laufen nach Inaktivität ab, Eingaben werden serverseitig geprüft.
- Barrierefreiheit: Kontraste, Untertitel für Ansagen, Spiele ohne reine Farbunterscheidung (zusätzlich Symbole), alternative Steuerung.
- Offline-Fähigkeit (PWA): Zum Startbildschirm hinzufügbar, Assets werden zwischengespeichert.
- Debug-/Test-Modus für mich: Bots hinzufügen, Spiele einzeln starten, Ping simulieren.

## 10. Recherche und Inspiration (bitte vor dem Bauen selbst nochmal prüfen und weiter recherchieren)
Recherchiere vor Phase 1 ähnliche Spiele (Web-Suche, Doku, Store-Seiten) und übernimm die besten Ideen in Inhalt, UI und Einstellungen. Das habe ich schon gefunden. Nutze es als Startpunkt, nicht als Obergrenze:

**Jackbox Party Packs (Handy als Controller, Raumcode)**
- Spieler öffnen im Handy-Browser eine Webadresse und geben den Raumcode ein: keine App, kein Download.
- Raumcode kann vorgelesen werden; Raumcode lässt sich verstecken, bis alle bereit sind (damit keine Fremden hineinkommen).
- Einstellungen im Raum: Tutorials überspringen, Zuschauer/Publikum an/aus, Spiel mit Passwort, "Spiel nur vom Host-Controller aus starten", Nachbereitung/Teilen nach dem Spiel.
- Audio-Regler getrennt: Gesamtlautstärke, Musik, Soundeffekte, Sprecher-Stimme. Lässt sich auch noch ändern, nachdem der Raum schon erstellt ist.
- Barrierefreiheit: Untertitel für alle Ansagen, Einstellung gegen Bewegungsempfindlichkeit (weniger Animation), Inhalts-Filter und Moderation, mehrere Sprachen.
- Zuschauer können per Code mitmachen (zum Beispiel abstimmen), ohne selbst Spieler zu sein.
→ Übernimm: Link/Code ohne Installation, versteckbarer Code, Passwort-Raum, Host-only-Start, Zuschauer-Modus, Untertitel, Bewegungs-reduziert-Schalter, Sprecher-Stimme getrennt regelbar, Einstellungen jederzeit änderbar.

**Mario Party (Superstars, Jamboree)**
- Minispiele in Formaten: jeder gegen jeden, 2 gegen 2, 1 gegen 3, Duell (1 gegen 1), Highscore-Spiele und Sport/Puzzle.
- Kurze Erklärung vor jedem Spiel, Übungsmöglichkeit, Münzen/Punkte als Belohnung und Bonus-Mechaniken.
→ Übernimm: Spielformate pro Minispiel markieren (FFA, Team, 1 gegen alle, Duell, Highscore), Übungsrunde, Bonus-Runden mit doppelten Punkten. Bonus: Wenn möglich, optionales "Brettspiel-Modus" (Spielfigur zieht über ein Brett, Minispiele entscheiden über Felder/Münzen).

**Fall Guys, Stumble Guys, Party Animals (Lobbys und Custom-Spiele)**
- Eigene Lobbys per Code; der Host wählt Spielmodus, Spielerzahl, Runden, kann Fähigkeiten an/aus schalten, Bots auffüllen lassen, hat "Auf Standard zurücksetzen".
- Hosts können Lobby-Name, Passwort und Spielerlimit setzen und Spieler entfernen; Custom-Spiele geben teils keine Belohnungen.
- Große Lobbys (bis 32 Spieler), Avatare/Kosmetik, Level-Editor für eigene Strecken.
→ Übernimm: Custom-Party-Menü mit "Auf Standard zurücksetzen", Bot-Auffüllen, Lobby-Name, Passwort, Spielerlimit, Kosmetik, optional später ein Editor für eigene Labyrinthe/Fragen.

**skribbl.io, Gartic Phone, Kahoot (Browser-Raumspiele)**
- Privater Raum, Link teilen, Name eingeben, fertig; Einstellungen für Rundenzahl, Zeitlimit pro Zug, Sprache, eigene Wortlisten.
- Gartic Phone bietet viele Spielmodi und ein Punkte-System; Kahoot-Stil: schnelle Quizfragen am Handy, Punkte nach Tempo.
→ Übernimm: Eigene Wortlisten/Fragen vom Host (für Mal-Raten, Wortblitz, Quiz-Rakete), Sprache wählbar, Zeit pro Zug einstellbar, Anonymer Start ohne Konto, Punkte nach Tempo.

**Zusätzlich von dir recherchieren und einbauen**
- Weitere Vorbilder: Brawl Stars/Stumble-Guys-Steuerung, Mario Party Jamboree, Among Us (Lobby-Einstellungen), Kahoot (Podium-Animation), Bonk.io, Smash Karts, Hole.io, HaxBall.
- Was bei Handy-Controllern gut funktioniert: Layout, Daumenzonen, Totzonen, Haptik, Latenz-Anzeige.
- Beliebte Lobby-Einstellungen anderer Party-Spiele (Spielerzahl, Zuschauer, Passwort, Moderation, Inhalts-Filter) und Standard-Menüs für Grafik/Audio/Steuerung.
- Zeige mir am Ende kurz: Was habe ich von welchem Spiel übernommen? Was habe ich bewusst weggelassen und warum?

## 11. Abgabe
- Veröffentliche das Ganze als spielbaren Link (zum Beispiel über PlayDrop oder anderes Hosting, das dir zur Verfügung steht) und zuerst privat zum Testen.
- Liefere: den Link, eine kurze Anleitung (wie ich einen Raum erstelle und Freunde einlade), die Liste der 25 Spiele mit Status (fertig/Teilweise/Offen), bekannte Fehler und deine Annahmen.
- Halte den Quellcode so organisiert, dass ich später einzelne Spiele ändern, neue hinzufügen und das Design anpassen kann.
- Wenn etwas zu groß für eine Antwort ist, baue es in Etappen, melde den Stand und mach direkt weiter.

Fang jetzt an: erst kurzer Plan, dann Phase 1.
