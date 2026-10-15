import { describe, expect, it } from 'vitest';
import { formatPrice, formatTradeAlert, formatUsdCompact } from '../formatter.js';
import type { HyperliquidFill } from '../../types/index.js';

const NOW = 1704067200000;

function fill(overrides: Partial<HyperliquidFill>): HyperliquidFill {
  return {
    coin: 'ETH',
    px: '3000',
    sz: '2',
    side: 'B',
    time: NOW,
    startPosition: '0',
    dir: 'Open Long',
    closedPnl: '0',
    hash: '0xabc',
    oid: 1,
    crossed: true,
    fee: '1',
    tid: 1,
    ...overrides
  };
}

const alert = (fills: HyperliquidFill[]) => formatTradeAlert(fills, 'Loracle', NOW);

describe('formatTradeAlert', () => {
  it('summarises many fills as one trade with total notional and average price', () => {
    const result = alert([
      fill({ sz: '100', px: '3000', tid: 1 }),
      fill({ sz: '300', px: '3004', tid: 2, startPosition: '100' })
    ]);
    expect(result.title).toBe('🟢 Loracle opened LONG ETH');
    // 100 * 3000 + 300 * 3004 = 1,201,200 at a VWAP of 3003
    expect(result.body).toBe('$1.2M @ $3,003');
  });

  it('says "added to" when a position already existed, with its new size', () => {
    const result = alert([fill({ dir: 'Open Short', side: 'A', sz: '10', px: '50000', startPosition: '-30' })]);
    expect(result.title).toBe('🔴 Loracle added to SHORT ETH');
    expect(result.body).toBe('$500K @ $50,000 · now $2M');
  });

  it('says "closed" with PnL when the position ends flat', () => {
    const result = alert([
      fill({ dir: 'Close Short', side: 'B', sz: '1', startPosition: '-3', closedPnl: '100.5', tid: 1 }),
      fill({ dir: 'Close Short', side: 'B', sz: '2', startPosition: '-2', closedPnl: '25', tid: 2 })
    ]);
    expect(result.title).toBe('🔴 Loracle closed SHORT ETH');
    expect(result.body).toBe('$9K @ $3,000 · +$126 PnL');
  });

  it('says "reduced" with the share of the position when some remains', () => {
    const result = alert([fill({ dir: 'Close Long', side: 'A', sz: '1', startPosition: '4', closedPnl: '-42' })]);
    expect(result.title).toBe('🟢 Loracle reduced LONG ETH');
    expect(result.body).toBe('$3K @ $3,000 · 25% of position · -$42 PnL');
  });

  it('treats float dust after many closing fills as fully closed', () => {
    const fills = Array.from({ length: 10 }, (_, i) =>
      fill({ dir: 'Close Long', side: 'A', sz: '0.1', startPosition: (1 - i * 0.1).toString(), tid: i })
    );
    expect(alert(fills).title).toBe('🟢 Loracle closed LONG ETH');
  });

  it('reports flips with the new side', () => {
    const result = alert([fill({ dir: 'Long > Short', side: 'A', sz: '5', startPosition: '2' })]);
    expect(result.title).toBe('🔴 Loracle flipped to SHORT ETH');
    expect(result.body).toContain('now $9K');
  });

  it('flags liquidations', () => {
    const result = alert([fill({
      dir: 'Close Long', side: 'A', sz: '4', startPosition: '4', closedPnl: '-900',
      liquidation: { markPx: '2990', method: 'market' }
    })]);
    expect(result.title).toBe("⚠️ Loracle's LONG ETH was liquidated");
    expect(result.body).toContain('-$900 PnL');
  });

  it('handles spot trades and HIP-3 coins', () => {
    expect(alert([fill({ dir: 'Buy', coin: 'HYPE' })]).title).toBe('⚪ Loracle bought HYPE');
    expect(alert([fill({ coin: 'xyz:NVDA' })]).title).toBe('🟢 Loracle opened LONG xyz:NVDA');
  });

  it('says how long ago a delayed (caught-up) trade happened', () => {
    const result = formatTradeAlert([fill({ time: NOW - 3 * 60 * 60 * 1000 })], 'Loracle', NOW);
    expect(result.body).toBe('$6K @ $3,000 · 3h ago');
  });
});

describe('number formatting', () => {
  it('compacts dollar amounts', () => {
    expect(formatUsdCompact(812.4)).toBe('$812');
    expect(formatUsdCompact(45_230)).toBe('$45.2K');
    expect(formatUsdCompact(1_234_567)).toBe('$1.23M');
    expect(formatUsdCompact(2_000_000_000)).toBe('$2B');
  });

  it('keeps meaningful precision on prices', () => {
    expect(formatPrice(77001.5)).toBe('$77,001.5');
    expect(formatPrice(3.25228)).toBe('$3.25');
    expect(formatPrice(0.0032514)).toBe('$0.003251');
  });
});
