# 1-2-34 – Architektur und Plan

Stand: 2026-12-11. Grundlage: `docs/PROMPT.md` (der vollständige Auftrag).

## Ziel

Browser-Partyspiel-Sammlung mit 25 Minispielen für 2–12 Spieler. Jeder spielt auf dem eigenen
Handy oder PC, alle sind live verbunden. Beitritt per Link, Code oder QR, ohne Konto und ohne Installation.

## Entscheidungen

| Thema | Entscheidung | Warum |
|---|---|---|
| Verbindung | Supabase Realtime (Projekt `1-2-34`, `wvaycgwwoxblgplzilyd`, eu-central-1) | Vom Nutzer gewählt (Variante A): kein Konto, 12 Spieler, Link-Beitritt |
| Autorität | Das Gerät des Hosts rechnet Spielstand, Zeit und Punkte | Supabase hat keinen eigenen Spielserver; Host-Wechsel bei Abgang |
| Datenverkehr | **WebRTC direkt Host↔Spieler**, Supabase nur für Lobby, Verbindungsaufbau und als Ausweichweg | Supabase Free erlaubt nur **100 Nachrichten/s pro Projekt**, und jede zugestellte Kopie zählt mit. Ein 12er-Actionspiel über Supabase allein würde das sprengen (siehe unten) |
| Technik | Vite + TypeScript, ohne Framework; UI als DOM, Spiele auf Canvas 2D | Klein und schnell auf alten Handys |
| Build | Eine einzige HTML-Datei (vite-plugin-singlefile), ≤ 10 MiB | PlayDrop-HTML-Weg, privat testbar |
| Sound | Komplett per Web Audio erzeugt (Effekte und Musik) | Keine Lizenzfragen, winzige Dateigröße |
| Tests | Vitest (Logik), Playwright mit mehreren Tabs (Ende-zu-Ende) | |
| Sprache | Deutsch zuerst, Texte in `src/i18n/de.ts`, Englisch vorbereitet | |

### Nachrichten-Budget (Supabase Free)

- Limit: 100 Ereignisse/s pro Projekt, gezählt beim Senden **und** pro Empfänger. 2 Mio. pro Monat.
- Broadcast an 12 Spieler = 13 Ereignisse. Bei 10 Aktualisierungen/s wären das allein 130/s → zu viel.
- Deshalb:
  1. Laufende Spieldaten fließen über WebRTC-Datenkanäle (Stern: Host ↔ jeder Spieler). Das kostet kein Supabase-Budget.
     Im gleichen WLAN klappt das praktisch immer, über Mobilfunk meistens (STUN).
  2. Klappt WebRTC für einen Spieler nicht, läuft er über Supabase weiter (Ausweichweg), mit reduzierter Rate.
  3. Supabase-Kanäle: `r:<CODE>` (Host → alle: Raumzustand, Signalisierung) und `r:<CODE>:h` (Spieler → Host).
     Eingaben gehen nie an alle, sondern nur an den Host.
  4. Presence nur für „wer ist da“ (ändert sich selten).
  5. „Parallele“ Spiele (jeder spielt seine eigene Kopie mit gleichem Zufalls-Seed) senden nur Fortschritt (≤ 4/s) und Endergebnis.

## Bausteine

```
src/
  main.ts                 Start, Router zwischen Bildschirmen
  core/
    types.ts              Gemeinsame Typen (Player, RoomState, Settings, …)
    game-api.ts           Schnittstelle jedes Minispiels (siehe unten)
    registry.ts           Liste aller Spiele
    scoring.ts            Punkte pro Platz, Boni, Comeback, Gesamtwertung
    rng.ts                Zufall mit Seed (gleich für alle)
    storage.ts            localStorage (Profil, Einstellungen, Statistiken)
    bots.ts               Bot-Rahmen
  net/
    transport.ts          Schnittstelle: send(to, msg), onMessage, Peers
    supabase-relay.ts     Supabase-Broadcast/Presence
    webrtc.ts             WebRTC-Stern, Signalisierung über Supabase
    hybrid.ts             WebRTC bevorzugt, Supabase als Ausweichweg
    room.ts               Raum: erstellen/beitreten, Host-Wahl, Wiedereinstieg, Zustand
    clock.ts              Zeitabgleich (Ping, gemeinsamer Countdown)
  ui/                     Bildschirme: Start, Profil, Lobby, Host-Einstellungen, Intro,
                          HUD, Ergebnis, Finale, Einstellungen, Steuerungs-Editor
  audio/                  Klangsynthese, Effekte, Musik
  input/                  Joystick, Tasten, Wischen, Neigen; Layout-Editor
  games/<id>/             ein Ordner pro Minispiel
  i18n/
```

### Schnittstelle eines Minispiels

Die Begriffe aus dem Auftrag (init, start, input, update, render, ende, ergebnis) sind auf zwei Seiten verteilt:
Der **Host** rechnet, jeder **Spieler** zeigt an und schickt Eingaben.

```ts
interface GameMeta {
  id: string; name: string; description: string;   // max. 2 Sätze
  category: 'action' | 'race' | 'arena' | 'brain' | 'memory' | 'creative';
  formats: ('ffa' | 'team' | 'duel' | '1vAll' | 'highscore')[];
  minPlayers: number; maxPlayers: number;
  durationSec: number;                               // Standarddauer
  netMode: 'parallel' | 'shared';                    // eigene Kopie oder gemeinsame Welt
  controls: ControlLayout;                           // Standard-Steuerung
}

interface HostGame {           // läuft nur beim Host
  init(ctx: HostCtx): void;    // Spieler, Seed, Einstellungen
  start(): void;
  input(playerId: string, input: unknown): void;
  update(dt: number): void;    // feste Rate, z. B. 30 Hz
  snapshot(): unknown;         // was die Spieler sehen müssen (klein halten)
  botInput(playerId: string, difficulty: number): unknown | null;
  isOver(): boolean;
  result(): Ranking;           // Platzierungen + Highlights
}

interface ClientGame {         // läuft auf jedem Gerät, auch beim Host
  init(ctx: ClientCtx, el: HTMLElement): void;
  start(): void;
  applySnapshot(s: unknown): void;
  render(dt: number): void;    // requestAnimationFrame
  end(): void;                 // Aufräumen
}
```

### Ablauf

Start → Profil → Raum erstellen / beitreten → Lobby (Host stellt ein, alle sehen es live) → alle bereit →
Countdown → für jede Runde: Intro-Karte → Probe (10 s, abschaltbar) → Spiel → Ergebnis + Gesamtwertung →
Übergang → … → Finale mit Siegerehrung und Titeln → nochmal / neue Auswahl / Lobby.

### Raum-Logik

- Raumcode: 6 Zeichen aus einem Alphabet ohne Verwechslungen (kein 0/O, 1/I/L). Link: `…?r=CODE`.
- Spieler-ID pro Gerät und Raum in localStorage → Wiedereinstieg mit Platz und Punkten.
- Host-Wahl: Der Host ist der verbundene Spieler mit dem frühesten Beitritt. Geht er, übernimmt der nächste den zuletzt verteilten Raumzustand.
- Läuft gerade ein Spiel, wenn der Host wechselt, wird die Runde abgebrochen und ohne Wertung neu gestartet.
- Passwort (optional): Der Host lässt nur Spieler mit passendem Passwort-Hash zu. Der Hash geht privat (`ToPlayer {t:'pw'}`, nie im
  Broadcast/RoomState) an jeden zugelassenen Spieler; ein neu gewählter Host setzt das Passwort damit weiter durch. Entfernte Spieler
  stehen in `RoomState.kicked` und bleiben auch nach einem Host-Wechsel draußen.
- Split-Brain: Hosten zwei Geräte denselben Raum, gibt das mit dem späteren `joinedAt` auf (wird Client, sendet `hello`); der früheste bleibt Host.
- Start: Standard (`hostOnlyStart: false`) darf jeder Spieler starten, sobald alle bereit sind (`ToHost {t:'start'}`); Erzwingen bleibt Host-Sache.
- Debug-Modus: `?debug=1` (bleibt in sessionStorage) zeigt dem Host einen 🐞-Knopf: Bots, alle Spiele einzeln starten, Ping simulieren, Phase überspringen.
- Räume ohne Aktivität verfallen von selbst (Supabase-Kanäle existieren nur, solange jemand verbunden ist).

## Phasen

1. **Grundgerüst**: Verbindung (Relay + WebRTC), Räume, Lobby, Host-Einstellungen, UI-Rahmen, Sound-System,
   Spiel-Schnittstelle, Bots, Debug-Modus, ein Test-Spiel. Test: 3 Tabs spielen eine Runde durch.
2. **Erste 5 Spiele** komplett. Danach Prüfung (Code, Synchronisation, Leistung).
3. **Restliche 20 Spiele** in 4er-Paketen.
4. **Bestenlisten, Statistiken, Erfolge, PWA, Feinschliff**. Bestenlisten in Supabase-Datenbank, Plausibilitätsprüfung serverseitig.
5. **Abgabe**: privater PlayDrop-Link, Anleitung, Spiele-Status, bekannte Fehler, Annahmen.

## Offene Punkte

- **Einladungslink auf PlayDrop:** PlayDrop teilt immer nur die Spielseite, keine eigene URL. Ein Raumcode kann nur als
  „Launch-Payload“ mitreisen (`sdk.host.share({ payload })`, max. 256 Zeichen), und das braucht den Paket-Weg mit SDK
  statt der einfachen HTML-Datei. Plan: In Phase 5 als Paket hochladen, Teilen-Button nutzt das SDK, wenn es da ist,
  sonst `?r=CODE`. Raumcode eintippen funktioniert immer.

## Eigene Annahmen (vom Nutzer korrigierbar)

- Bestenlisten zählen nur in normalen Partien (nicht im Debug-Modus, nicht mit Bots).
- Erste 5 Spiele (Phase 2): Ampel-Reflex, Farben-Chaos, Zahlen-Jagd, Ballon-Pump, Schleimspur. Vier „parallele“ und ein
  „gemeinsames“ Spiel, damit beide Netz-Arten früh geprüft werden.
- Actionspiele mit gemeinsamer Welt (Kart, Hockey, Auto-Fußball, Schleimspur, Königsteich, Münzen-Fang) sind bei mehr als
  8 Spielern auf Supabase-Ausweichweg nur eingeschränkt flüssig. Mit WebRTC gibt es diese Grenze nicht.
