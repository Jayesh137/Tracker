import type { Position } from '../types';

// Size changes below this are float noise, not trades
const MIN_SIZE_CHANGE_PCT = 1;

/**
 * Describes what traded between two position snapshots. Compares position
 * SIZE, not notional: notional moves with price, which reported price swings
 * as position increases/reductions.
 */
export function summarizeChanges(previous: Position[], next: Position[]): string[] {
  const changes: string[] = [];
  const prevMap = new Map(previous.map(p => [p.coin, p]));
  const nextMap = new Map(next.map(p => [p.coin, p]));

  for (const current of next) {
    const before = prevMap.get(current.coin);
    if (!before) {
      changes.push(`${current.coin} ${current.side} opened`);
      continue;
    }

    if (before.side !== current.side) {
      changes.push(`${current.coin} flipped ${before.side} to ${current.side}`);
      continue;
    }

    const beforeSize = Math.abs(before.size);
    if (beforeSize <= 0) continue;

    const deltaPct = ((Math.abs(current.size) - beforeSize) / beforeSize) * 100;
    if (Math.abs(deltaPct) >= MIN_SIZE_CHANGE_PCT) {
      changes.push(`${current.coin} ${current.side} ${deltaPct > 0 ? 'increased' : 'reduced'} ${Math.abs(deltaPct).toFixed(0)}%`);
    }
  }

  for (const before of previous) {
    if (!nextMap.has(before.coin)) {
      changes.push(`${before.coin} ${before.side} closed`);
    }
  }

  return changes.slice(0, 4);
}
