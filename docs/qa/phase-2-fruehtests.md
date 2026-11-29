# Phase 2 – die vier Frühtests aus B4 (28.11.2026)

Alle Läufe: `tests/e2e/raum.spec.ts` (Playwright, Chromium, Profil `desktop`, Bots über `?bot=1`, Bedienung des
Warteraums über die echte Oberfläche) und `tests/unit/net-sim.test.ts` (Vitest, LocalHub mit virtueller Zeit).
Transport offline: `BroadcastChannelTransport` (`?netz=lokal`). Gegen das echte Supabase-Projekt siehe unten.

## (1) 4 Spieler in 4 Browser-Tabs

| Lauf | Ergebnis |
|---|---|
| 4 Tabs, Runde 90 s (`?testdauer=90`), Tab 3 lädt nach 25 s neu | bestanden: gleiche Spieler-ID nach dem Neuladen, `sync` holt Feed und Punkte, er fängt weiter; Ergebnis bei allen 4 Tabs identisch, keine Konsolenfehler |
| 4 Tabs, echte 5-Minuten-Runde (`CTD_E2E_LANG=1`) | bestanden (5,7 min): Ergebnis bei allen identisch (357 / 332 / 281 / 242 Punkte) |
| Host schließt den Tab (3 Tabs) | bestanden: `pagehide` → Host schickt `phaseEnd Aborted`, alle anderen sind sofort im Startmenü mit „Der Gastgeber hat die Runde beendet.“ |
| Vitest: 4 Bots × 5 min, Reconnect im Drill, Host-Absturz, 3 % Verlust, überholende Nachrichten | 58 Tests grün; Endstand überall gleich, Lücken werden per `sync` geheilt |

## (2) Handy + PC zusammen

Ein Kontext mit Touch, PC-Fenster 1280×720 als Host, Handy hochkant 390×844 tritt per Link bei, 90-s-Runde:
bestanden, Ergebnis identisch, keine Konsolenfehler. Bilder: `docs/qa/phase-2/{warteraum,spiel,ergebnis}-{pc,handy}.png`,
`finale-pc.png`. **Grenze:** BroadcastChannel verbindet nur Tabs desselben Browser-Kontexts. Echte getrennte
Geräteprofile (iPhone + Desktop) gehen erst mit Supabase (siehe unten).
Nach den Bildern geändert: Host-Hinweis im Spiel blendet nach 10 s aus, goldener Finale-Himmel kräftiger,
Emotes auf schmalen Bildschirmen in einer Zeile.

## (3) Host-Tab im Hintergrund

Headless-Chromium hält jede Seite „sichtbar“; `Page.setWebLifecycleState('frozen')` wirkte dort nicht.
Ersatz: virtuelle Zeit des Host-Tabs per CDP anhalten (`Emulation.setVirtualTimePolicy pause`) = eingefrorener Tab.

- **Verhalten:** Der Client bricht **6,0 s nach dem Anhalten** ab: „Verbindung zum Gastgeber verloren“, zurück ins Menü.
  Das sind die Presence-Zeitüberschreitung (3,5 s, nur BroadcastChannel) plus `net.client.hostLostGraceS` (5 s);
  die Messung lief ab 2 s nach dem Anhalten.
- **Kurze Pausen** (unter etwa 8 s) überstehen die Clients: Der Host kehrt in die Presence zurück, bevor die Wartezeit
  abläuft (Vitest „Host stürzt ab“ prüft die Wartezeit).
- **Wacht ein Host nach langer Pause auf**, holt `tickRound` alle fälligen Phasen sofort nach. Gesehen mit der
  CDP-Policy `advance`: Die Runde sprang bis in die Lobby.
- **Gedrosselter Hintergrund-Tab** (Chrome: Timer höchstens 1×/s, nach 5 min 1×/min):
  - Der Host-Takt fällt auf 1 Hz.
  - Bisse kommen bis zu 1 s später.
  - Ein Anschlag wird nach Host-Uhr bewertet; bei 1 s Takt endet das Biss-Fenster (0,6 s + 0,35 s Zuschlag)
    meist zu spät, Fische entkommen öfter.
  - Darum der Hinweis an Handy-Hosts: „Bleib in diesem Tab … Ist ein PC dabei, sollte er hosten.“
    Er steht im Warteraum und 10 s im Spiel.
- **Bei Supabase** hängt der Abbruch an der Realtime-Presence: Die Verbindung bleibt, solange der Socket-Herzschlag
  durchkommt [UNGEPRÜFT, auf echtem Handy messen].

## (4) Nachrichten pro Runde (Debug-Zähler `MessageBudget`, `window.__KK.net.budget`)

| Lauf | Sendungen im Raum | Zustellungen (≈ × 3 Empfänger) | größte Posten |
|---|---|---|---|
| Browser, 4 Tabs, 5 min | **2.768** (Host: 1.372 gesendet + 1.396 empfangen) | ≈ 8.300 | reel 998, lure 711, shadows 609, rodState 146 |
| Browser, 4 Tabs, 90 s | 957 | ≈ 2.900 | reel 356, lure 249, shadows 189 |
| Vitest, 4 Bots × 5 min | 3.070 | 9.210 | reel 1.113, lure 888, shadows 609 |

Ziel B4: < 15.000 pro 5-Minuten-Runde mit 4 Spielern. Damit erfüllt, auch wenn Supabase jede Zustellung einzeln zählt
[UNGEPRÜFT, wie Supabase zählt].

## Echtes Supabase-Projekt

- **Netz:**
  - Node erreicht das Projekt: Auth über HTTPS, Realtime über WebSocket bis `SUBSCRIBED`.
  - Chromium erreicht die Auth-API (Test „Supabase im Browser“).
- **Transport-Rundlauf** (zwei `SupabaseTransport`, öffentlicher Kanal):
  - Puffer bis SUBSCRIBED, Nachrichten in beide Richtungen, Presence-Beitritt und -Austritt, Absender-Bindung
    funktionieren.
  - **Befund:** Supabase stellt Nachrichten eines Absenders nicht immer in Reihenfolge zu (ping#5 vor #4).
    Deshalb puffert der Client Host-Nachrichten bis zu `net.client.reorderWindowS` = 0,5 s und sortiert sie.
- **Blocker:** `signInAnonymously` antwortet `422 anonymous_provider_disabled`.
  - Die Supabase-Runde mit 2 getrennten Browser-Kontexten (`CTD_E2E_SUPABASE=1`) ist deshalb noch nicht gelaufen.
  - Das Spiel zeigt „Mehrspieler ist noch nicht freigeschaltet“.
- **Private Kanäle:** RLS-Regeln in `supabase/migrations/20261128120000_realtime_raum.sql`, noch nicht angewendet.
  Bis dahin ist der Kanal öffentlich.
  - **Risiko:** Wer den 6-stelligen Code kennt (31⁶ ≈ 887 Mio.), kann mithören und Nachrichten senden; der Host
    prüft alle Absichten.
  - Gefälschte `from`-Felder kann auch ein privater Kanal nicht verhindern (Broadcast-Nutzdaten sind frei).
