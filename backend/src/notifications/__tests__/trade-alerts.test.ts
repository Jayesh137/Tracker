import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeAlertBatcher } from '../trade-alerts.js';
import type { HyperliquidFill } from '../../types/index.js';

const W = '0x1234567890abcdef1234567890abcdef12345678';

function fill(tid: number, overrides: Partial<HyperliquidFill> = {}): HyperliquidFill {
  return {
    coin: 'ETH', px: '3000', sz: '1', side: 'B', time: tid, startPosition: '0', dir: 'Open Long',
    closedPnl: '0', hash: '0x', oid: tid, crossed: true, fee: '0', tid, ...overrides
  };
}

describe('TradeAlertBatcher', () => {
  let flushed: Array<{ wallet: string; tids: number[] }>;
  let batcher: TradeAlertBatcher;

  beforeEach(() => {
    vi.useFakeTimers();
    flushed = [];
    batcher = new TradeAlertBatcher((wallet, fills) => {
      flushed.push({ wallet, tids: fills.map(f => f.tid) });
    }, 5_000, 30_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends one alert for a burst of fills once it goes quiet', async () => {
    for (let i = 1; i <= 50; i++) {
      batcher.add(W, fill(i));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(flushed).toEqual([]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(flushed).toEqual([{ wallet: W, tids: Array.from({ length: 50 }, (_, i) => i + 1) }]);
  });

  it('never holds a continuous burst longer than the max hold', async () => {
    for (let i = 1; i <= 40; i++) {
      batcher.add(W, fill(i));
      await vi.advanceTimersByTimeAsync(1_000);
    }
    // 30s cap: the first alert went out mid-burst, the rest form a second
    expect(flushed.length).toBe(1);
    expect(flushed[0].tids.length).toBe(30);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(flushed.length).toBe(2);
    expect(flushed.flatMap(f => f.tids).length).toBe(40);
  });

  it('keeps coins, directions and wallets apart', async () => {
    batcher.add(W, fill(1));
    batcher.add(W, fill(2, { coin: 'BTC' }));
    batcher.add(W, fill(3, { dir: 'Close Long', side: 'A' }));
    batcher.add('0xother', fill(4));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(flushed.map(f => f.tids)).toEqual([[1], [2], [3], [4]]);
  });

  it('flushAll sends pending alerts immediately', async () => {
    batcher.add(W, fill(1));
    await batcher.flushAll();
    expect(flushed).toEqual([{ wallet: W, tids: [1] }]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(flushed.length).toBe(1);
  });

  it('keeps working after a send fails', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const failing = new TradeAlertBatcher(() => {
      calls++;
      if (calls === 1) throw new Error('push down');
    }, 5_000, 30_000);
    failing.add(W, fill(1));
    await vi.advanceTimersByTimeAsync(5_000);
    failing.add(W, fill(2));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toBe(2);
    errors.mockRestore();
  });
});
