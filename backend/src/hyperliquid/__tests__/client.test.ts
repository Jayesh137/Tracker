import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HyperliquidClient } from '../client.js';

const TEST_WALLET = '0x0ddf9bae2af4b874b96d287a5ad42eb47138a902';

function jsonResponse(data: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data)
  } as Response;
}

describe('HyperliquidClient', () => {
  let client: HyperliquidClient;

  beforeEach(() => {
    client = new HyperliquidClient();
    vi.restoreAllMocks();
  });

  describe('getPositions', () => {
    const ETH_POSITION = {
      type: 'oneWay',
      position: {
        coin: 'ETH',
        entryPx: '3421.5',
        leverage: { type: 'cross', value: 10 },
        liquidationPx: '3000.0',
        marginUsed: '342.15',
        maxTradeSzs: ['100', '100'],
        positionValue: '8553.75',
        returnOnEquity: '0.15',
        szi: '2.5',
        unrealizedPnl: '125.50'
      }
    };
    const emptyPerp = {
      assetPositions: [],
      marginSummary: { accountValue: '0', totalMarginUsed: '0', totalNtlPos: '0', totalRawUsd: '0' },
      withdrawable: '0'
    };

    // Route mocked Hyperliquid /info calls by request type (order-independent)
    function mockInfo(handlers: Record<string, (body: any) => unknown>) {
      return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const key = body.dex ? `${body.type}:${body.dex}` : body.type;
        const handler = handlers[key] ?? handlers[body.type];
        if (!handler) return jsonResponse({ error: `unmocked ${key}` }, false, 500);
        const data = handler(body);
        if (data instanceof Error) throw data;
        return jsonResponse(data);
      });
    }

    const portfolio = (total: string) => [
      ['day', { accountValueHistory: [[1, '1'], [2, total]], pnlHistory: [], vlm: '0' }],
      ['perpDay', { accountValueHistory: [[2, '0']], pnlHistory: [], vlm: '0' }]
    ];

    it("uses Hyperliquid's portfolio total as account value", async () => {
      mockInfo({
        'clearinghouseState': () => ({
          assetPositions: [ETH_POSITION],
          marginSummary: { accountValue: '10000', totalMarginUsed: '342.15', totalNtlPos: '8553.75', totalRawUsd: '9657.85' },
          withdrawable: '9657.85'
        }),
        'clearinghouseState:xyz': () => emptyPerp,
        'allMids': () => ({ ETH: '3500' }),
        'allMids:xyz': () => ({}),
        'spotClearinghouseState': () => ({
          balances: [
            { coin: 'USDC', token: 0, total: '5000', hold: '0', entryNtl: '0' },
            // Illiquid token with a nonsense spot mid must not inflate the value
            { coin: 'MAX', token: 734, total: '10000000', hold: '0', entryNtl: '0' }
          ]
        }),
        'portfolio': () => portfolio('15123.45')
      });

      const result = await client.getPositions(TEST_WALLET);

      expect(result.positions).toHaveLength(1);
      expect(result.positions[0]).toMatchObject({ coin: 'ETH', size: 2.5, currentPrice: 3500, side: 'long' });
      expect(result.account.accountValue).toBe(15123.45);
      expect(result.account.totalMarginUsed).toBe(342.15);
      // withdrawable 9657.85 + free spot USDC 5000
      expect(result.account.availableBalance).toBe(14657.85);
    });

    it('does not count spot USDC held as perp margin (unified account) as available', async () => {
      mockInfo({
        'clearinghouseState': () => ({
          assetPositions: [ETH_POSITION],
          marginSummary: { accountValue: '2600', totalMarginUsed: '1200', totalNtlPos: '8553.75', totalRawUsd: '0' },
          withdrawable: '0'
        }),
        'clearinghouseState:xyz': () => emptyPerp,
        'allMids': () => ({ ETH: '3500' }),
        'allMids:xyz': () => ({}),
        'spotClearinghouseState': () => ({
          balances: [{ coin: 'USDC', token: 0, total: '3300', hold: '3000', entryNtl: '0' }]
        }),
        'portfolio': () => portfolio('2900')
      });

      const result = await client.getPositions(TEST_WALLET);
      expect(result.account.accountValue).toBe(2900);
      // withdrawable 0 + (3300 total - 3000 held)
      expect(result.account.availableBalance).toBe(300);
    });

    it('falls back to perp value + free spot USDC when portfolio is unavailable', async () => {
      mockInfo({
        'clearinghouseState': () => ({
          assetPositions: [],
          marginSummary: { accountValue: '2600', totalMarginUsed: '0', totalNtlPos: '0', totalRawUsd: '0' },
          withdrawable: '0'
        }),
        'clearinghouseState:xyz': () => emptyPerp,
        'allMids': () => ({}),
        'allMids:xyz': () => ({}),
        'spotClearinghouseState': () => ({
          balances: [{ coin: 'USDC', token: 0, total: '3300', hold: '3000', entryNtl: '0' }]
        }),
        'portfolio': () => new Error('portfolio down')
      });

      const result = await client.getPositions(TEST_WALLET);
      // held USDC is already inside the perp account value — count it once
      expect(result.account.accountValue).toBe(2900);
      expect(result.account.availableBalance).toBe(300);
    });

    it('falls back to perp-only values when spot and portfolio both fail', async () => {
      mockInfo({
        'clearinghouseState': () => ({
          assetPositions: [],
          marginSummary: { accountValue: '10000', totalMarginUsed: '0', totalNtlPos: '0', totalRawUsd: '0' },
          withdrawable: '10000'
        }),
        'clearinghouseState:xyz': () => emptyPerp,
        'allMids': () => ({}),
        'allMids:xyz': () => ({}),
        'spotClearinghouseState': () => new Error('spot down'),
        'portfolio': () => new Error('portfolio down')
      });

      const result = await client.getPositions(TEST_WALLET);
      expect(result.account.accountValue).toBe(10000);
      expect(result.account.availableBalance).toBe(10000);
    });
  });

  describe('getTrades', () => {
    it('should fetch, deduplicate, and transform fills', async () => {
      const fill = {
        coin: 'ETH',
        px: '3421.5',
        sz: '2.5',
        side: 'B',
        time: 1704067200000,
        startPosition: '0',
        dir: 'Open Long',
        closedPnl: '0',
        hash: '0xabc',
        oid: 1,
        crossed: false,
        fee: '0.85',
        tid: 123
      };

      // Duplicate fills in a response must be deduplicated
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse([fill, fill]));

      const result = await client.getTrades(TEST_WALLET);

      expect(result.trades).toHaveLength(1);
      expect(result.trades[0]).toMatchObject({
        id: '123',
        coin: 'ETH',
        direction: 'Open Long',
        size: 2.5
      });
      expect(result.incomplete).toBe(false);
    });

    it('initial load uses only the recent-fills endpoint (no paged time windows)', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse([]));

      const result = await client.getTrades(TEST_WALLET);

      const types = fetchSpy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).type);
      // Fills endpoints ignore `dex`: one call already covers every perp DEX
      expect(types).toEqual(['userFills']);
      expect(result.hasMore).toBe(true);
    });

    it('windowed load makes a single userFillsByTime call (no per-DEX duplicate)', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse([]));

      await client.getTrades(TEST_WALLET, Date.now() - 1000, Date.now());

      const bodies = fetchSpy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
      expect(bodies.map(b => b.type)).toEqual(['userFillsByTime']);
      expect(bodies[0].dex).toBeUndefined();
    });

    it('marks the result incomplete when the fills request fails', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({}, false, 429));

      const result = await client.getTrades(TEST_WALLET);
      expect(result.incomplete).toBe(true);
      expect(result.trades).toEqual([]);
    });
  });

  describe('getFillsSince', () => {
    it('makes one userFillsByTime call and returns fills oldest first', async () => {
      const mk = (tid: number, time: number) => ({
        coin: 'xyz:NVDA', px: '1', sz: '1', side: 'B', time, startPosition: '0', dir: 'Open Long',
        closedPnl: '0', hash: '0x', oid: tid, crossed: false, fee: '0', tid
      });
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse([mk(2, 200), mk(1, 100)]));

      const fills = await client.getFillsSince(TEST_WALLET, 50);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fills.map(f => f.tid)).toEqual([1, 2]);
    });

    it('throws when Hyperliquid fails instead of reporting no fills', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({}, false, 429));
      await expect(client.getFillsSince(TEST_WALLET, 0)).rejects.toThrow();
    });
  });

  describe('transformPosition', () => {
    it('should transform Hyperliquid position to app format', () => {
      const hlPosition = {
        coin: 'ETH',
        entryPx: '3421.5',
        leverage: { type: 'cross', value: 10 },
        liquidationPx: '3000.0',
        marginUsed: '342.15',
        maxTradeSzs: ['100', '100'] as [string, string],
        positionValue: '8553.75',
        returnOnEquity: '0.15',
        szi: '2.5',
        unrealizedPnl: '125.50'
      };

      const position = client.transformPosition(hlPosition);

      expect(position.coin).toBe('ETH');
      expect(position.size).toBe(2.5);
      expect(position.entryPrice).toBe(3421.5);
      expect(position.side).toBe('long');
      expect(position.leverage).toBe(10);
    });

    it('should detect short positions from negative size', () => {
      const hlPosition = {
        coin: 'BTC',
        entryPx: '97000',
        leverage: { type: 'cross', value: 5 },
        liquidationPx: '105000',
        marginUsed: '1940',
        maxTradeSzs: ['1', '1'] as [string, string],
        positionValue: '9700',
        returnOnEquity: '-0.05',
        szi: '-0.1',
        unrealizedPnl: '-50'
      };

      const position = client.transformPosition(hlPosition);

      expect(position.side).toBe('short');
      expect(position.size).toBe(0.1);
    });
  });
});
