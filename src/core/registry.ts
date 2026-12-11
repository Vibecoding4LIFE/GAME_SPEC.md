// All mini-games, discovered automatically: every src/games/<id>/index.ts with a default-exported
// GameModule is registered. Adding a game = adding a folder. Order: by folder name.
import type { GameModule } from './game-api';

const modules = import.meta.glob<{ default: GameModule }>('../games/*/index.ts', { eager: true });

export const GAMES: GameModule[] = Object.keys(modules)
  .sort()
  .map((path) => modules[path].default)
  .filter((g): g is GameModule => !!g && typeof g.createHost === 'function');

export function getGame(id: string): GameModule | undefined {
  return GAMES.find((g) => g.meta.id === id);
}
