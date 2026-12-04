# QA Phase 1 – „Angeln fühlt sich gut an“ – vollständige Abnahme

Prüfer: qa-pruefer (hat den Code nicht geschrieben). Datum: 28.11.2026. Geprüfter Stand: Commit `cbf8629` (nach der
Überarbeitung von Steuerung/UI). Ersetzt den Zwischenstand vom selben Tag.

> **Hinweis zum Prüfstand:** Während meiner Prüfung hat jemand anders `dist/` neu gebaut (09:38 Uhr). Außerdem gibt es
> nicht committete Änderungen an `src/ui/frames.ts` und `src/ui/theme.css` (09:45 Uhr, 9-Slice-Rahmen), die nicht von mir
> stammen. Die Touch-Durchläufe ab ca. 09:38 liefen gegen diesen neuen Build. Die Änderungen betreffen nur Rahmen-Optik,
> nicht Eingabe oder Logik.

## 1. Befehle

| Befehl | Ergebnis | Beweis |
|---|---|---|
| `npm run build` | **bestanden** (Exit 0) | prebuild (Daten + Vitest) grün; `index-*.js` 1 724 kB (gzip 468 kB) |
| `npm run lint` | **bestanden** (Exit 0) | ESLint + `tsc --noEmit` ohne Meldung (auch mit den neuen QA-Dateien) |
| `npm test` | **bestanden** | `Test Files 20 passed (20) · Tests 267 passed (267)` |
| `npm run test:e2e` | **bestanden** (Exit 0) | `41 passed, 19 skipped (6,9 min)`, darunter: iframe-Tastatur, iframe-Touch auf 4 Handy-Profilen, Ladebildschirm mit Titel (5 Profile), Pixelraster (5 Profile × 2 Szenen), alle 13 Verhaltensarten (4,2 min), Drill-Video |
| QA-Spieltests `npx playwright test -c tests/qa/playwright.qa.config.ts` | **bestanden** (alle Tests grün nach Behebung von Fehlern in meinem eigenen Test-Harness) | Ergebnisse in `docs/qa/phase-1/qa-*.json` und `qa-*.png` |

## 2. Abnahmepunkte

| # | Punkt | Urteil | Beweis |
|---|---|---|---|
| 1 | Wurf mit Kraftbalken | bestanden | Leertaste halten → `Casting`, loslassen → Wurf; Touch: „Halten: Auswerfen!“ (`qa-iphone-2-kraftbalken.png`) |
| 1a | Perfekter Wurf | bestanden | 3/3 Würfe mit 0,59 s Halten → `perfectCast: true` im Fangeintrag; Banner „Perfect cast!“ (`qa-perfekter-wurf.png`) |
| 1b | Fehlwurf | bestanden | 30 ms halten → Köder direkt am Steg, Kamera bleibt bei x = 0 (weiter Wurf: x = 189) (`qa-fehlwurf.png`, `qa-weiter-wurf.png`) |
| 2 | Zonen | bestanden (Abweichung dokumentiert) | in Metern aus `worlds.json`, Entscheidung 28.11. im Log; `cast.zone.*` entfernt |
| 3 | Sinken/Stoppen | bestanden | S halten / Knopf „Halten: Sinken!“ → Tiefe > 0, Loslassen stoppt (E2E + QA) |
| 4 | Tiefenanzeige + „Schnur zu kurz“ | bestanden | RO1 = 20 m: weit werfen, 7 s sinken → Tiefe bleibt bei 20 m, rot „Line too short!“ (`qa-schnur-zu-kurz.png`) |
| 5 | Zupfer / Biss / Anschlagfenster | bestanden | zu früh (im Zupfer) → „Too early – fish scared off!“, Zustand `Waiting` (`qa-zu-frueh.png`); zu spät → `late` (`qa-zu-spaet.png`); sofort → `perfectStrike: true`; nach 0,55 s → `perfectStrike: false`, gefangen (`qa-wurf-anschlag.json`) |
| 6 | Drill mit allen 13 Verhaltensarten | Logik bestanden, **Vorwarnung nicht bestanden** | Eigene Strategie per Tastatur im iframe: **13/13 gefangen, alle im 1. Versuch** (`qa-strategie.json`). Per Touch auf dem iPhone: Ruhig, Taucher, Springer, Zickzack 4/4 (`qa-touch-iphone.json`). **Aber:** Die Vorwarnungen aus D 1.7 sind im Bild nicht zu sehen → K-1 |
| 6a | Gegenprobe: falsche Reaktion | teilweise | Ohne Reaktion (Spannung mittig, nie lenken): Springer 3/3 verloren (`jumpShake`), Versteckspieler hakt fest und lässt sich per 3× Tippen im Takt lösen. Taucher, Trickser und Aufbläher werden aber **trotzdem gefangen** (`qa-gegenprobe.json`) → M-2 |
| 7 | Fang-Präsentation | bestanden | Fang-Karte mit Sprite, NEU!-Stempel, Länge/Gewicht/Punkte, Größenklasse (`qa-fang-Taucher.png`, `qa-iphone-5-fang.png`) |
| 8 | Fangeimer + Verkauf | bestanden | 2 Einträge, „Alles verkaufen · 50“ → 0 → 50 Münzen, Eimer leer (`qa-eimer.png`, `qa-eimer-verkauft.png`) |
| 9 | Spawn-Formel | bestanden (Unit) | `tests/unit/game-spawn.test.ts`: Tiefe/Zone/Zeit/Wetter/Köder/Ereignis/Pity |
| 10 | Tageszeit / Wetter | bestanden | Morgen + Nebel, Abend + Regen, Nacht + Gewitter (Windpfeil), Tag + Bewölkt, Fridolin-Vorhersage (`qa-welt-*.png`); kleine Anmerkung K-6 |
| 11 | Größe/Gewicht | bestanden | Unit `game-size.test.ts`; Fang-Karten zeigen plausible Werte (Schleie 34 cm / 527 g, Rotauge 21 cm / 118 g) |
| 12 | Schillernd | bestanden (kleine Lücke K-4) | Debug „forceShiny“ funktioniert; Fang-Karte mit Regenbogen-Banner, getauschter Palette und Funkeln (`qa-schillernd-karte.png`); im Lexikon 3 Sterne + Schillernd-Stern |
| 13 | Lexikon | bestanden | Ausgeschlitzter F013 → „gesichtet“ mit Hinweistext; F001/F004 → gefangen; 17 Silhouetten „???“; Sterne; 2/20-Kreis (`qa-lexikon-schillernd.png`, `qa-lexikon-gesichtet.png`) |
| 14 | Spielstand überlebt Neuladen | bestanden | nach `reload()`: Münzen 50, F001/F004 `caught`, F013 `seen` (`qa-lexikon-eimer.json`) |
| 15 | Parallax/Steg/Boot/Wasser | bestanden | alle Screenshots; Pixelraster **auch im Drill** fehlerfrei: 75 156 Läufe, 0 falsch (`qa-raster-drill.json`) |
| 16 | Touch **und** Tastatur | bestanden | Tastatur im sandboxed iframe nach Klick (13 Fänge); Touch mit echten CDP-Touch-Ereignissen und mehreren Fingern (Kurbeln + ◀/▶ gleichzeitig) auf iPhone (4 Fänge) und Android quer (1 Fang); Knöpfe ≥ 48 px, Hauptknopf 104 px |
| 17 | Debug-Menü: Fisch/Verhalten/Schillernd erzwingen | bestanden | Hooks `forceFish`, `forceBehavior`, `forceShiny`, Zeit, Wetter |
| 18 | Vitest Spawn/Punkte/Größe/Drill | bestanden | 234 Punkte (`game-score.test.ts:13`); Anschlagfenster 0,8 / 0,45 / 0,9 s; Schnurriss 0,35 s / 0,5 s (L02) / Druck → 0,35 s (`game-drill.test.ts`); die neuen Tests rechnen weiter mit den Spec-Zahlen × `scale` (keine Tautologie) |
| 19 | Drill-Video | bestanden | `docs/qa/phase-1/drill.webm`: VP8, 1280×720, **23,9 s**. Kontaktbogen (ffmpeg, 1 Bild/3 s): Einführung → Biss → Drill mit Spannungs-/Distanzbalken → Fang-Karte „Rainbow Trout“ |
| 20 | i18n de/en vollständig, keine hart codierten Texte | bestanden | 678/678 Schlüssel, keiner leer; grep in `src/scenes`, `src/ui`: keine Texte |
| 21 | Keine Spielzahlen in `src/game` | bestanden | grep: nur Kommentare |
| 22 | Konsole ohne Fehler | bestanden | alle E2E- und QA-Tests prüfen das. Anmerkung: Die Tests blenden „GL Driver/GPU stall“ aus (SwiftShader-Meldungen im Headless-Browser) |
| 23 | Leistung | **nicht prüfbar auf echtem Gerät** | headless, 1 Worker: Desktop Ø 27,1 FPS (22–37), iPhone-Emulation Ø 18,9 (13–30), Software-WebGL; nur Richtwerte |

## 3. Nachprüfung der Befunde aus dem Zwischenstand

| Befund | Status | Beweis |
|---|---|---|
| S1 erster Druck nach „Escaped“ verschluckt | **behoben** | `session.ts:244-251`: Quittieren und Wurf beginnen in einem Schritt |
| S2 Halten holt Schnur ein | **behoben** | eigene Aktion „Einholen“ (Taste R / Knopf); Halten = nur Sinken bzw. Kurbeln |
| S3 Touch-Lenken mit 180 ms Verzögerung | **behoben** | sichtbare ◀/▶-Knöpfe ohne Haltezeit (E2E prüft `steer = −1` nach 150 ms); Zickzack per Touch 2/2 und 1/1 gefangen |
| S4 Haptik | **behoben** | `src/ui/feedback.ts`: Zupfer, Biss, rot, Sprung, Blinker, Hänger, Fang, Riss; Rand-Puls als Ersatz ohne Vibration (iPhone/iframe) |
| S5 kein Ton | **offen** (Platzhalter) | `src/scenes/welt/sfx.ts` meldet nur Anlässe, `src/audio/` ist leer, steht in `docs/platzhalter.md` → K-5 |
| S6 Spannungsbalken unlesbar | **behoben** | Beschriftung „Tension“/„Distance“, weiße Nadel (`qa-iphone-4-drill.png`) |
| S7 Angler hochkant nicht im Bild | **behoben** | `qa-iphone-4-drill.png` zeigt Steg, Angler und Rute |
| S8 kein Titel beim Laden | **behoben** | E2E „Ladebildschirm“ (5 Profile): `.ld__title` = „Catch that Dih!“, ≥ 36 px |
| S9 doppeltes Zeiger-Ende | **behoben** | `touchControls.ts:204` beendet jeden Zeiger nur einmal |
| S10 Tests ohne echte Bedienung | **behoben** | `tests/e2e/iframe.spec.ts` + Harness; zusätzlich meine Mehrfinger-Durchläufe |
| M1 Schillernd unsichtbar | **behoben** (Rest K-4) | Fang-Karte, Debug-Schalter |
| M2 Video-Test rot | **behoben** | E2E grün, Video 23,9 s |
| M3 nur 1 Aktion je Drill | **teilweise** | Erste Aktion kommt jetzt nach höchstens 1–2 s. In meinen Tastatur-Drills (~10 s) kamen bei Springer, Versteckspieler, Aufbläher, Stromer und Blinker trotzdem nur **1** Aktion; per Touch (längerer Drill) 3–4 Sprünge. Der Aufbläher hat laut Log bewusst nur 1 Aktion. |
| K1 „Schnur zu kurz“ in W1 nie | **behoben** | RO1 = 20 m (Spec-Abweichung, im Log) |
| K2 Zonen-Werte tot | **behoben** | Entscheidung im Log, `cast.zone` entfernt |

## 4. Bugliste

### Kritisch
| # | Datei:Zeile | Befund | Reproduktion |
|---|---|---|---|
| K-1 | `src/scenes/welt/FishLayer.ts:88-113` (einzige Drill-Darstellung), `src/scenes/WeltScene.ts:436-440` | **Die Vorwarnungen aus D 1.7 sind nicht zu sehen.** Es gibt kein zitternder Schatten (Zappler), kein Drehen/Wasserstreifen (Sprinter), keine Blasen (Taucher), kein Wölben (Springer), kein Pfeil-Blinken (Zickzack), kein Flossenzucken (Trickser), keine blinkende Deckung (Versteckspieler), keinen runden Fisch (Aufbläher), keine blauen Funken / kein flackernder Balken (Stromer) und kein Durchsichtig-Werden vor dem Blinken. Es gibt nur: den Knopf „Hochreißen!“ (Taucher), Vibration bzw. Rand-Puls (Springer, Blinker) und `sfx.emit` ohne Ton. Der Spieler kann deshalb erst auf die Aktion reagieren, nicht auf die Warnung. Die Abnahme-Forderung „jede Verhaltensart erleben … inkl. Telegraph“ ist damit nicht erfüllt. Meine 13/13 gelangen nur, weil die Strategie das Drill-Protokoll (`drillLog`) liest. | `forceBehavior('Stromer')` usw., beim Ereignis `telegraph:*` einen Screenshot machen: `qa-verhalten-*.png` zeigt jeweils einen ganz normalen Schatten. Im Code: `grep telegraph src/scenes` findet nur Ton-, Haptik- und Knopf-Hooks. |

### Mittel
| # | Datei:Zeile | Befund | Reproduktion |
|---|---|---|---|
| M-2 | `Data/balancing.csv` `drill.behavior.*` | Bei Taucher, Trickser und Aufbläher spielt die richtige Reaktion kaum eine Rolle: Mit „Spannung mittig, nie lenken, nie hochreißen“ werden alle drei 3/3 gefangen. Der Trickser ist so sogar schneller (16 s statt 24 s). Nur der Springer bestraft falsches Verhalten. Zusammen mit K-1 fühlen sich die Verhaltensarten gleich an. | `qa-gegenprobe.json` (QA-Test „Gegenprobe“) |
| M-3 | `src/core/pixelScale.ts` (ganzzahliger Zoom), HUD `src/scenes/welt/Hud.ts` | Lesbarkeit bei kleinem Zoom. In der Artifact-Vorschau (iframe, 28 px Kopfleiste) läuft das Spiel auf einem 1280×720-Desktop nur mit **1×** (HUD-Schrift ≈ 5 px). Auf dem iPhone 13 (636 px Höhe) sind es **2 Gerätepixel = 0,67 CSS-px** je Spielpixel: „Perfect“, „Day“ und der Kraftbalken sind dann winzig. Das ist B3-konform, aber genau die Umgebung, in der der Nutzer testet. Vorschlag: Die Kern-Anzeigen (Kraft, Spannung, Meldungen) als HTML-Overlay in CSS-Größe, oder ab Zoom < 2 CSS-px größere HUD-Varianten. | `qa-schnur-zu-kurz.png`, `qa-iphone-1-bereit.png`, `qa-iphone-3-warten.png` |

### Klein
| # | Datei:Zeile | Befund |
|---|---|---|
| K-4 | `src/ui/bucket.ts:150`, `src/ui/lexicon.ts:164/189`, `docs/platzhalter.md:7` | Die Schillernd-Palette gibt es nur auf der Fang-Karte. Eimer-Vorschaubild und Lexikon zeigen den Fisch in Normalfarben (`qa-eimer.png`, `qa-lexikon-schillernd.png`). Der Platzhalter-Eintrag „Schillernd … Phase 1“ ist veraltet. |
| K-5 | `src/audio/` leer, `src/scenes/welt/sfx.ts` | Kein Ton (Pling, Schnur-Ton, Bremse, Blinker-Glöckchen). Steht in `docs/platzhalter.md`, fehlt aber für das „Drillgefühl“ (D 1.6) und das Blinker-Signal (D 1.7). |
| K-6 | Backdrop/Tönung | Bei Nacht bleibt das Wasser fast so türkis wie am Tag; D 1.9 nennt „Nachtblau“ (`qa-welt-Nacht-Gewitter.png`). Teilweise schon als Platzhalter vermerkt. |
| K-7 | `src/scenes/welt/FishLayer.ts:108` | Der gehakte Fisch wird nur auf `grundTiefsterY` begrenzt, nicht auf den Grund an seiner Stelle. Beim Tauchen hochkant steckt er sichtbar im Uferhang (`qa-iphone-4-drill.png`). |
| K-8 | `src/game/drill.ts:217` | `as unknown as Record<…>` umgeht die Typen der Balancing-Daten. `firstActionMaxS` sollte im Balancing-Typ stehen. |
| K-9 | Entscheidungen 28.11. | Spec-Abweichungen (Ausdauer ×1,5, RO1 20 m statt 25 m, Zonen in Metern) sind protokolliert, also kein Bug. Sie sollten aber bei der Spec-Freigabe durch den Nutzer bestätigt werden. |

## 5. Spielgefühl (ehrlich)

- **Ist erkennbar, was zu tun ist?** Ja. Die Einführung „So angelst du“ (4 Schritte), die Hinweiszeile oben links („Hold (Space): reel · (A)/(D) steer · (W) lift rod“) und der Hauptknopf mit wechselnder Beschriftung („Halten: Auswerfen!“ → „Halten: Sinken!“ → „Anschlagen!“ → „Halten: Kurbeln!“, rot „Hochreißen!“ beim Taucher) führen gut durch.
- **Taktung:** Drills dauerten 10–34 s, Wurf bis Kescher etwa 20–45 s – das passt zu D 1.1.
- **Schwierigkeit:** Für Welt 1 eher leicht. Meine einfache Strategie fing alles im ersten Versuch, und auch ohne jede Reaktion gingen 4 von 5 Arten an den Haken. Die Verhaltensarten unterscheiden sich vor allem in der Bewegung (Sprung, Tauchen, Richtungswechsel), nicht in dem, was der Spieler tun muss (K-1, M-2).
- **HUD auf dem Handy hochkant:** Spannung und Distanz sind beschriftet und im Drill gut lesbar. Im Warte-Zustand sind Kraftbalken und Tiefenanzeige bei Zoom 2 sehr klein (M-3). Die Touch-Knöpfe sind groß und klar beschriftet.
- **Rückmeldung:** Haptik bzw. Rand-Puls vorhanden, Bildschirmwackeln bei Biss/Sprung, Banner für Perfekt/zu früh/Riss. Es fehlt Ton (K-5).

## 6. QA-Dateien

- Tests: `tests/qa/playwright.qa.config.ts`, `tests/qa/phase1-spiel.qa.ts`. Sie laufen nicht mit `npm run test:e2e`. Inhalt: 13 Verhaltensarten mit eigener Strategie, Wurf/Anschlag, Lexikon/Eimer/Neuladen, Wetter + Raster im Drill, Touch-Fänge, Gegenprobe, Diagnosen. Mein Touch-Helfer muss bei Mehrfinger-Eingabe alle Finger loslassen und neu drücken, weil CDP keinen einzelnen Finger freigibt; das ist im Code erklärt.
- Ergebnisse: `docs/qa/phase-1/qa-*.json`, Screenshots `docs/qa/phase-1/qa-*.png`.

## 7. Zusammenfassung

- Build, Lint, 267 Unit-Tests und 41 E2E-Tests sind grün. Konsole ohne Fehler, Pixelraster auch im Drill sauber, i18n vollständig.
- Die Steuerung funktioniert jetzt im sandboxed iframe, per Tastatur und per echtem Mehrfinger-Touch. Alle 10 Steuerungsbefunde, M1, M2, K1 und K2 sind behoben, M3 teilweise.
- Gespielt: 13 Fänge per Tastatur (alle 13 Verhaltensarten) und 5 per Touch (iPhone hochkant, Android quer). Dazu Anschlag zu früh/zu spät/perfekt, perfekter Wurf, Fehlwurf, „Schnur zu kurz“, Schillernd, Lexikon gesichtet/gefangen, Verkauf und Neuladen.
- **Kritisch (K-1):** Die Vorwarnungen der Verhaltensarten sind im Bild nicht zu sehen. Der Spieler kann nur auf die Aktion reagieren, nicht vorher.
- **Mittel:** Die richtige Reaktion lohnt sich nur beim Springer (M-2). HUD-Schrift ist in der Vorschau bei Zoom 1–2 sehr klein (M-3).
- **Klein:** Schillernd-Palette nur auf der Fang-Karte, kein Ton, Nachtwasser kaum blau, Fisch im Hang beim Tauchen, Typ-Umgehung in `drill.ts`.
- Leistung ist auf echtem Gerät nicht prüfbar (headless Desktop Ø 27 FPS, iPhone-Emulation Ø 19 FPS).

**Gesamturteil: nicht abgenommen – wegen eines kritischen Befunds (K-1).** Alle anderen Abnahmepunkte sind bestanden oder
haben nur kleine Auflagen. Wenn K-1 behoben und M-2 nachjustiert ist, empfehle ich die Abnahme. Für die Nachprüfung genügt
`tests/qa/phase1-spiel.qa.ts` (Gegenprobe + Screenshots bei `telegraph:*`).

---

# 2. Abnahme (Nachprüfung) – 29.11.2026

Prüfer: qa-pruefer (hat den Code nicht geschrieben). Geprüfter Stand: Commit `4e9a595` (Code-Änderungen seit der
1. Abnahme in `ae30d6c`…`18c1d15`, u. a. `src/game/drill.ts`, `src/scenes/welt/FishLayer.ts`, `Hud.ts`, `hudLayout.ts`,
`Backdrop.ts`, `Data/balancing.csv`), dazu UI-Feinschliff und Phase-2-Startmenü. Prüfskripte (neu, nur QA):
`tests/qa/phase1-nachpruefung.qa.ts` (Browser, iframe-Harness), `tests/qa/gegenprobe-logik.qa.test.ts` +
`tests/qa/vitest.qa.config.ts` (Logik-Simulation). Alle Ergebnisse unter `docs/qa/phase-1/abnahme2/`.

Aufruf (vom Repo-Wurzelverzeichnis!): `npx playwright test -c tests/qa/playwright.qa.config.ts phase1-nachpruefung`
bzw. `npx vitest run -c tests/qa/vitest.qa.config.ts`.

## A. Befehle

| Befehl | Ergebnis | Beweis |
|---|---|---|
| `npm run build` | **bestanden** (Exit 0) | prebuild: `Test Files 28 passed · Tests 341 passed`; `index-*.js` 1 827 kB (gzip 500 kB), Supabase lazy in eigenem Chunk |
| `npm run lint` | **bestanden** (Exit 0) | ESLint + `tsc --noEmit` ohne Meldung (inkl. der neuen QA-Dateien) |
| `npm test` | **bestanden** | `Test Files 28 passed (28) · Tests 341 passed (341)` |
| `npm run test:e2e -- --workers=2` | **bestanden** (Exit 0) | `47 passed, 53 skipped (11,0 min)`, 0 fehlgeschlagen; darunter `telegraph.spec.ts` (4,2 min), iframe Tastatur/Touch, Pixelraster, 13 Verhaltensarten, Raum-Tests (Phase 2) |
| Konsole | **ohne Fehler** | alle E2E- und QA-Tests prüfen `console.error`/`pageerror` (nur SwiftShader-„GPU stall“ ausgeblendet) |

Hinweis: `npm run test:e2e` überschreibt die eingecheckten Entwickler-Bilder `docs/qa/phase-1/telegraph-*.png`,
`feedback-*.png` und `drill.webm`. Ich habe sie danach per `git checkout` auf den committeten Stand zurückgesetzt.

## B. K-1 Vorwarnungen (D 1.7) – jede selbst ausgelöst

Methode: im sandboxed iframe (Desktop 1280×720 → Weltzoom 1, iPhone 13 hochkant → Weltzoom 2 Gerätepixel), Fisch/Verhalten
per Debug-Hook, Autopilot drillt. **(a) Echtzeit:** sobald `telegraph` gesetzt ist, 3 Bilder ohne Anhalten
(`k1-<gerät>-<verhalten>-live0..2.png`). **(b) angehalten:** Hook `freezeAtTelegraph`, 350 ms Animation
(`k1-<gerät>-<verhalten>-frozen.png`). Alle 22 Serien erreicht (`k1-desktop.json`, `k1-iphone.json`). Ausschnitte
vergrößert angesehen; verglichen mit `telegraph-*.png` des Entwicklers (dort Seite direkt, Zoom 2, nur angehalten).

| Verhalten | Spec-Vorwarnung | Im Bild? | Eindeutig erkennbar? |
|---|---|---|---|
| Zappler | Schatten zittert | ja (±2 px alle 40 ms, nur in Bewegung sichtbar) | ja, als Zittern; 0,3 s |
| Sprinter | Schatten dreht sich, Wasserstreifen | ja: 3 weiße Streifen + Wenden | **ja** (Desktop und iPhone) |
| Taucher | Blasen steigen auf | ja, aber Blasen-Sprites ≈ 3–4 Spielpixel, hellblau auf Türkis | **schwach**: Ist der Fisch nahe der Oberfläche (häufig, sobald eingeholt), platzen die Blasen sofort (`ny <= surf+2`) → praktisch unsichtbar (`k1-desktop-taucher-*`). In tiefem Wasser gut sichtbar (`klein-iphone-taucher-tauchgang-0.png`). Auf Touch erscheint zusätzlich der rote Knopf „Hochreißen!“ schon in der Vorwarnung – auf dem PC fehlt dieses Zweitsignal |
| Springer | Wasser wölbt sich, Schatten steigt | ja: weißer Schaumbuckel 24×5 px | ja (liegt oft über dem Fischrücken, wirkt dann wie ein weißer Streifen) |
| Zickzack | Pfeil blinkt | ja (HUD-Pfeil aus/an alle 70 ms, 0,25 s) | **schwach**: Der Pfeil pulsiert ohnehin dauernd gelb/orange; 0,25 s Blinken (≈ 2 Takte) ist davon kaum zu unterscheiden. In keinem der 3 Echtzeitbilder war der Pfeil gerade aus |
| Trickser | einzelnes Flossenzucken 0,4 s vorher | ja: Fisch wendet für 30 % der Vorwarnung (0,12 s) und hebt sich 1 px | vorhanden, bewusst subtil. Achtung: im **angehaltenen** Entwicklerbild bleibt das Zucken dauerhaft stehen – in Echtzeit sind es ≈ 7 Bilder bei 60 Hz |
| Versteckspieler | Schatten steuert auf Deckung, Deckung blinkt | ja: roter 2-px-Rahmen um das Kraut, Fisch zieht hin | **ja**, sehr deutlich |
| Aufbläher | Fisch wird rund (+ Quietschen) | ja: Silhouette pulsiert auf doppelte Höhe | **ja**. Ton fehlt (K-5, Platzhalter) |
| Stromer | blaue Funken | ja: 10 Funken (2×2-px-Zickzack) um den Fisch | **ja**; Balken flackert während des Stoßes |
| Blinker | Fisch wird durchsichtig (+ Glöckchen) | ja: Alpha 0,6 → 0,3 | **ja**; Ton fehlt (K-5), Vibration/Rand-Puls vorhanden |
| Hitzkopf | Schnur glüht orange | ja, ab 1/3 Hitze orange, ab 2/3 rot-orange | ja (frozen); bei niedriger Hitze noch weiß. Nur W5-relevant |

**Urteil K-1: behoben.** Alle 11 Vorwarnungen sind im Bild vorhanden, 8 davon klar erkennbar. Restpunkte Taucher
(PC, Fisch nahe Oberfläche) und Zickzack sind keine fehlenden Vorwarnungen mehr, sondern Lesbarkeit → **M-4**.

## C. M-2 Gegenprobe (falsche Reaktion wird bestraft)

**Browser** (Tastatur im iframe, Desktop; `m2-gegenprobe-browser.json`), je Verhaltensart 3× naiv (Spannung mittig, nie
lenken, nie hochreißen, keine Reaktion auf Vorwarnung, Hänger im Takt lösen), 3× meine Strategie aus der 1. Abnahme, 1× immer kurbeln:

| Verhalten | naiv | gut | immer kurbeln |
|---|---|---|---|
| Zappler | 3/3 gefangen | 3/3 | Riss |
| Sprinter | **0/3** (Riss nach 2,3 s) | 3/3 (≈ 20 s) | Riss |
| Taucher | **0/3** (Riss 2,3 s) | 3/3 (≈ 19 s) | Riss |
| Springer | **0/3** (abgeschüttelt) | 3/3 | Riss |
| Zickzack | 3/3 gefangen (10 s) | 3/3 (10 s) | Riss |
| Trickser | **0/3** (Riss ≈ 5 s) | 3/3 | Riss |
| Versteckspieler | 3/3 gefangen, aber mit Hänger (11,5–13 s statt 10 s) | 3/3 | Riss |
| Aufbläher | **0/3** (Riss 2,4 s) | 3/3 | Riss |
| Stromer | **0/3** (Riss 2,4 s) | 3/3 | Riss |
| Blinker | 3/3 | 3/3 | Riss |
| Hitzkopf | 3/3 | 3/3 | Riss |

**Logik** (30 Seeds, Seeds 1–3 einzeln, typischer W1-Fisch und F004; `gegenprobe-logik.json`): identisches Bild –
naiv 0/30 bei Sprinter, Taucher, Springer, Trickser, Aufbläher, Stromer; gut 30/30 bei allen 13; immer kurbeln 0/30 bei allen 13.

Bewertung je Art: Bei Zappler, Blinker, Hitzkopf (und Ruhig/Brocken) **ist** „Spannung mittig halten“ laut D 1.7 die
richtige Reaktion – dort ist „naiv gewinnt“ korrekt; falsch = immer kurbeln verliert 100 %. Versteckspieler: die Strafe
ist laut Spec der Hänger, der kommt (Hänger ohne Tippen löst sich nie, s. K-12). **Zickzack** bleibt ohne Strafe:
nie lenken 30/30 und sogar **falsch herum lenken 3/3 gefangen** (11,1 s statt 10 s, `gegenprobe-logik-zusatz.json`).

Zusatz Reaktionszeit (`gegenprobe-logik-reaktion-vorwarnung.json`, Spieler reagiert X s nach Beginn der Vorwarnung):
Sprinter/Taucher/Stromer/Aufbläher verzeihen ≥ 0,5 s; Springer bis 0,3 s (0,35 s: 13/20, 0,4 s: 0/20); **Trickser nur
bis 0,15 s** (0,25 s: 0/20), wenn man in der Schein-Müdigkeit „gierig“ mittig kurbelt. Menschliche Reaktion liegt bei
0,25–0,35 s, das Zucken ist 0,12 s sichtbar → auf die Vorwarnung selbst kann man beim Trickser praktisch nicht
rechtzeitig reagieren; es hilft nur, in jeder Müdigkeitsphase vorsorglich die Spannung zu senken → **M-6**.

**Urteil M-2: behoben** für Taucher, Trickser, Aufbläher (die Befunde der 1. Abnahme) sowie Sprinter und Stromer; die
richtige Strategie fängt weiterhin 100 %. **Nicht erfüllt** für Zickzack → **M-5**.

## D. M-3 HUD-Größe (Vorschau-Größe, iframe mit 28-px-Kopfleiste)

| Gerät | Weltzoom (Gerätepx) | HUD-Zoom | CSS-px je Welt-/HUD-Pixel | HUD-Schrift 10 px → CSS | Raster im Drill mit HUD |
|---|---|---|---|---|---|
| Desktop 1280×720 (iframe 1280×692, dpr 1) | 1 | 2 | 1 / **2** | **20 px** | 55 572 Läufe, **0 falsch** |
| iPhone 13 hochkant (390×636, dpr 3) | 2 | 4 | 0,67 / **1,33** | **13,3 px** | 80 147 Läufe, **0 falsch** |
| Pixel 7 quer (863×332, dpr 2,625) | 2 | 4 | 0,76 / **1,52** | **15,2 px** | 126 938 Läufe, **0 falsch** |

Beweis `m3-*.json`, `m3-*-1..4-*.png`. Vorher (1. Abnahme) ≈ 5 px bzw. 0,67 CSS-px. „Tension“, „Distance“, „Perfect“,
Tastenhinweise und Kraft-/Tiefenbalken sind jetzt gut lesbar. E2E `qa-pixelraster` grün auf 5 Profilen.
(Mein erster Lauf meldete Fehler am äußersten Canvas-Rand außerhalb der Spielfläche – das war mein Messfenster, nicht
das Spiel; Messung danach auf die Spielfläche aus `__KK.layout` begrenzt.)

**Urteil M-3: behoben.** Rest: hochkant ist das Wort „Distance“ rechts abgeschnitten („Distan“,
`m3-iphone-4-drill.png`) → K-13. Hinweis (keine Abweichung von B3): Die **Welt** bleibt in der Vorschau klein
(iPhone 0,67 CSS-px je Spielpixel, nutzt 240 von 390 CSS-px Breite, weil 12 Gerätepixel Höhe für Zoom 3 fehlen;
Desktop 640×360 in 1280×692). Das HUD überdeckt dadurch einen großen Teil der Szene. Entscheidung beim Nutzer (Frage 1).

## E. Kleinkram aus der 1. Abnahme

| # | Status | Beweis |
|---|---|---|
| K-4 Schillernd nur in Fang-Karte | **behoben** | Eimer-Vorschaubild in Schillernd-Palette + Chip „Shiny“ (`ui-eimer-schillernd.png`), Lexikon-Detail „3 of 3 stars · Caught shiny“ (`ui-lexikon-schillernd.png`). Rest: `docs/platzhalter.md:7` nennt Schillernd weiter als offenen Phase-1-Platzhalter (veraltet) |
| K-6 Nachtwasser | **behoben** | Wasserfarbe am selben Punkt Tag `(19,140,144)` → Nacht `(14,43,63)` (`klein-welt-Tag-Sonnig.png`, `klein-welt-Nacht-Sonnig.png`) |
| K-7 Fisch im Uferhang | **behoben** (Rest K-14) | Tauchgang hochkant: Fisch im Wasser vor dem Hang (`klein-iphone-taucher-tauchgang-0.png`). Die Schnur läuft aber gerade durch das Erdreich |
| K-8 `as unknown as` in drill.ts | **behoben** | `firstActionCfg()` typisiert; `grep "as unknown as" src/game` leer (nur noch `src/net/host.ts:296`, Phase 2) |
| K-5 kein Ton | offen (Platzhalter, unverändert) | `sfx.emit('squeak')` neu, aber kein Audio |

## F. UI-Feinschliff – noch bedienbar?

| Prüfung | Ergebnis | Beweis |
|---|---|---|
| Startmenü → „Allein angeln“ (Maus + Touch im iframe) | bestanden | alle QA- und E2E-Läufe starten darüber (`pickSolo`) |
| Fang-Karte (normal + schillernd), „In den Eimer“ per Maus und per Touch | bestanden | `ui-fangkarte.png`, `ui-fangkarte-schillernd.png`, `ui-iphone-fangkarte.png`, `cardClosedByTouch: true` |
| Eimer öffnen/schließen (Knopf ×), Verkauf | bestanden | `klein-ui-desktop.json` (`bucketRows: 2`, `bucketClosedByButton: true`); Verkauf in E2E |
| Lexikon öffnen, Eintrag, Esc schließt | bestanden | `ui-lexikon.png`, `lexClosedByEsc: true`, iPhone `lexOpen: true` |
| Einstellungen (Zahnrad) öffnen, Auswahl ändern, schließen – Maus und Touch | bestanden | `settingsOpen/Closed: true` auf Desktop und iPhone (`ui-einstellungen.png`, `ui-iphone-einstellungen.png`) |
| Nach den Menüs weiter spielbar per Touch | bestanden | Wurf per Touch → `Waiting` |
| Touch im iframe (E2E `iframe.spec.ts` auf 4 Handy-Profilen) | bestanden | E2E-Lauf oben |

## G. Stichproben übrige Abnahmepunkte

Wurf/Perfekt/Fehlwurf, Anschlag, 13 Verhaltensarten mit Fang, Fang-Karte, Eimer/Verkauf, Spielstand nach Neuladen,
Ladebildschirm, Drill-Video, Pixelraster, i18n, Konsole: alle durch den grünen E2E-Lauf (47/47) und meine Läufe oben
abgedeckt; meine Strategie fing in der Gegenprobe 33/33 Drills (11 Arten × 3). Keine Regression gefunden.

## H. Bugliste (2. Abnahme)

### Kritisch
keine.

### Mittel
| # | Datei:Zeile | Befund | Reproduktion |
|---|---|---|---|
| M-4 | `src/scenes/welt/FishLayer.ts` (Blasen: `if (ny <= surf + 2) b.life = 0`; Zickzack-Blinken `Hud.ts` `zigTele`), `sceneConfig.ts` `telegraph.arrowBlinkMs` | Zwei Vorwarnungen sind schlecht lesbar: **Taucher** – Blasen klein und kontrastarm, und wenn der gehakte Fisch nahe der Oberfläche ist, sterben sie sofort (auf dem PC gibt es kein Zweitsignal wie den roten Touch-Knopf). **Zickzack** – 0,25 s Blinken des ohnehin dauernd pulsierenden Pfeils ist davon nicht zu unterscheiden. | `k1-desktop-taucher-live*.png`, `k1-desktop-zickzack-live*.png` |
| M-5 | `src/game/drill.ts` (Zickzack: nur `counterF`) | **Zickzack bestraft falsches Verhalten nicht:** nie lenken 30/30 und 3/3 gefangen, sogar falsch herum lenken 3/3 (nur +1 s). Ziel „falsches Verhalten verliert in ≥ 2/3“ für diese aktive Art nicht erreicht. | `gegenprobe-logik.json`, `gegenprobe-logik-zusatz.json`, Browser `m2-gegenprobe-browser.json` |
| M-6 | `Data/balancing.csv` `Trickser.telegraphS 0.4`, `fleeTensionLimit 0.4`, `FishLayer` `finFlickShare 0.3` | **Trickser: Reaktionsfenster nach der Vorwarnung ≈ 0,15–0,2 s** (Spannung muss bei Fluchtbeginn ≤ 0,4 sein, das Zucken ist 0,12 s sichtbar). Wer in der Schein-Müdigkeit mittig kurbelt, verliert auch bei sofortiger Reaktion auf das Zucken. Das ist für Menschen kaum schaffbar; spielbar ist nur „bei Müdigkeit immer vorsorglich loslassen“. Vorschlag: Prüfung erst nach z. B. 0,3 s Flucht oder längere Vorwarnung/höhere Grenze. | `gegenprobe-logik-reaktion-vorwarnung.json` |

### Klein
| # | Datei:Zeile | Befund |
|---|---|---|
| K-5 | `src/audio/` | weiter kein Ton (Platzhalter) – Quietschen/Glöckchen fehlen als Vorwarnungs-Teil |
| K-12 | `src/game/drill.ts` (Hänger `left: Infinity`) | Hänger ohne Tippen löst sich nie und der Fisch entkommt nie (Simulation 240 s „timeout“). Kein Zeitlimit, kein Entkommen – Spieler ohne Taktgefühl steckt fest (Ausweg nur „Einholen“?) |
| K-13 | `src/scenes/welt/Hud.ts` (Distanz-Beschriftung hochkant) | „Distance“ hochkant rechts abgeschnitten („Distan“) – `m3-iphone-4-drill.png`, `k1-iphone-stromer-live0.png` |
| K-14 | `src/scenes/welt/Angler.ts` (Schnur) | Beim Tauchen läuft die Schnur gerade durch das Erdreich des Uferhangs (`klein-iphone-taucher-tauchgang-0.png`); außerdem bei schnellem Richtungswechsel zackige Schnur über der Rutenspitze (`k1-desktop-trickser-live0.png`, `k1-desktop-sprinter-live1.png`) |
| K-15 | `docs/platzhalter.md:7` | Schillernd-Eintrag veraltet |
| K-16 | `src/scenes/welt/FishLayer.ts` (`setScale(1, scaleY)`) | Aufbläher wird senkrecht ×2 gestreckt. Ganzzahlig, Raster bleibt sauber – B3 sagt aber „Fische nie skalieren“. Bitte als bewusste Ausnahme in `docs/entscheidungen.md` festhalten oder eigenen Aufbläh-Frame nutzen |

## I. Fragen an den Nutzer
1. Die Welt ist in der Vorschau klein (iPhone 0,67 CSS-px je Spielpixel, Desktop 1×). Das ist B3-konform. Soll das so
   bleiben, oder darf z. B. ein paar Pixel Rand der 640×360-Szene abgeschnitten werden, damit auf dem iPhone Zoom 3 passt?
2. Spec-Abweichungen aus der 1. Abnahme (K-9: Ausdauer ×1,5, RO1 20 m, Zonen in Metern) weiter bestätigen.

## J. Gesamturteil 2. Abnahme

**Bestanden, mit Auflagen.** Der kritische Befund K-1 ist behoben (alle 11 Vorwarnungen im Bild, 8 klar erkennbar),
M-2 ist für alle in der 1. Abnahme genannten Arten behoben, M-3 ist behoben (HUD 13–20 CSS-px Schrift, Pixelraster
exakt). Build, Lint, 341 Unit-Tests und 47 E2E-Tests sind grün, die Konsole ist fehlerfrei, der UI-Feinschliff hat
nichts kaputt gemacht. Offene Auflagen (keine davon blockiert Phase 1): M-4 (Taucher/Zickzack-Vorwarnung lesbarer
machen), M-5 (Zickzack ohne Strafe), M-6 (Trickser-Reaktionsfenster), Klein K-5, K-12 bis K-16.
