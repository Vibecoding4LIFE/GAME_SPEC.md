// All mini-games. Add new games here (import + push into GAMES).
import type { GameModule } from './game-api';
import debugTap from '../games/debug-tap';

export const GAMES: GameModule[] = [debugTap];

export function getGame(id: string): GameModule | undefined {
  return GAMES.find((g) => g.meta.id === id);
}
