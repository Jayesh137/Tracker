import type {
  HyperliquidClearinghouseState,
  HyperliquidFill,
  HyperliquidPosition,
  HyperliquidPortfolio,
  HyperliquidSpotState,
  Position,
  PositionsResponse,
  AccountSummary,
  Trade,
  TradesResponse
} from '../types/index.js';

const API_URL = 'https://api.hyperliquid.xyz';
const REQUEST_TIMEOUT_MS = 7_000;

export class HyperliquidClient {
  private async fetchWithTimeout(url: string, options: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  }

  private async postInfo<T>(body: Record<string, unknown>): Promise<T> {
    const response = await this.fetchWithTimeout(`${API_URL}/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`Hyperliquid API error: ${response.status}`);
    }

    return response.json() as Promise<T>;
  }

  async getAllMids(dex?: string): Promise<Record<string, string>> {
    const body: Record<string, string> = { type: 'allMids' };
    if (dex) {
      body.dex = dex;
    }
    return this.postInfo<Record<string, string>>(body);
  }

  async getPositions(address: string): Promise<PositionsResponse> {
    // Fetch positions, prices (both default and xyz DEX), spot balances and
    // Hyperliquid's own portfolio total in parallel
    const [defaultResponse, xyzResponse, defaultMidsResult, xyzMidsResult, spotState, portfolio] = await Promise.all([
      this.fetchWithTimeout(`${API_URL}/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'clearinghouseState',
          user: address
        })
      }),
      this.fetchWithTimeout(`${API_URL}/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'clearinghouseState',
          user: address,
          dex: 'xyz'
        })
      }).catch(() => null),
      this.getAllMids().catch(() => ({})),
      this.getAllMids('xyz').catch(() => ({})),
      this.postInfo<HyperliquidSpotState>({ type: 'spotClearinghouseState', user: address }).catch(() => null),
      this.postInfo<HyperliquidPortfolio>({ type: 'portfolio', user: address }).catch(() => null)
    ]);

    // Merge mids from both DEXes
    const mids = { ...defaultMidsResult, ...xyzMidsResult };

    if (!defaultResponse.ok) {
      throw new Error(`Hyperliquid API error: ${defaultResponse.status}`);
    }

    const defaultData: HyperliquidClearinghouseState = await defaultResponse.json();
    const defaultPositions = defaultData.assetPositions
      .filter(ap => parseFloat(ap.position.szi) !== 0)
      .map(ap => this.transformPosition(ap.position, mids[ap.position.coin]));

    // Perp account across both DEXes. "Available" uses the API's withdrawable
    // (accountValue - marginUsed goes negative on leveraged cross positions).
    let perpValue = parseFloat(defaultData.marginSummary.accountValue) || 0;
    let totalMarginUsed = parseFloat(defaultData.marginSummary.totalMarginUsed) || 0;
    let withdrawable = parseFloat(defaultData.withdrawable ?? '') || 0;

    // xyz DEX might not exist for all wallets, so handle gracefully
    let xyzPositions: Position[] = [];
    if (xyzResponse?.ok) {
      const xyzData: HyperliquidClearinghouseState = await xyzResponse.json();
      if (xyzData.assetPositions) {
        xyzPositions = xyzData.assetPositions
          .filter(ap => parseFloat(ap.position.szi) !== 0)
          .map(ap => this.transformPosition(ap.position, mids[ap.position.coin]));
      }
      if (xyzData.marginSummary) {
        perpValue += parseFloat(xyzData.marginSummary.accountValue) || 0;
        totalMarginUsed += parseFloat(xyzData.marginSummary.totalMarginUsed) || 0;
        withdrawable += parseFloat(xyzData.withdrawable ?? '') || 0;
      }
    }

    // Spot USDC: on unified accounts the USDC backing perp margin shows up as
    // `hold` and is already inside the perp account value — only the free
    // part adds to account value and to what can be deployed.
    const usdc = spotState?.balances?.find(b => b.coin === 'USDC');
    const freeSpotUsdc = usdc
      ? Math.max(0, (parseFloat(usdc.total) || 0) - (parseFloat(usdc.hold) || 0))
      : 0;

    // Account value: Hyperliquid's own portfolio total (perps + spot at its
    // prices). Thin spot books make our own spot pricing unreliable, so fall
    // back to perps + free USDC only when portfolio is unavailable.
    const account: AccountSummary = {
      accountValue: this.latestPortfolioValue(portfolio) ?? perpValue + freeSpotUsdc,
      totalMarginUsed,
      availableBalance: withdrawable + freeSpotUsdc
    };

    return {
      positions: [...defaultPositions, ...xyzPositions],
      account
    };
  }

  /** Latest point of the 1-day account value history, or null if missing. */
  private latestPortfolioValue(portfolio: HyperliquidPortfolio | null): number | null {
    const day = portfolio?.find(([period]) => period === 'day')?.[1];
    const last = day?.accountValueHistory?.[day.accountValueHistory.length - 1];
    if (!last) return null;
    const value = parseFloat(last[1]);
    return Number.isFinite(value) ? value : null;
  }

  async getTrades(address: string, startTime?: number, endTime?: number): Promise<TradesResponse> {
    const now = Date.now();
    const TWO_YEARS_MS = 2 * 365 * 24 * 60 * 60 * 1000;
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const oldestAllowed = now - TWO_YEARS_MS;

    // Determine if this is an initial load (no params at all)
    const isInitialLoad = startTime === undefined && endTime === undefined;

    // Initial load (no params): only userFills — the latest ~2000 fills per
    // DEX in one request each. Paging the last 30 days as well cost very
    // active wallets most of Hyperliquid's per-minute weight budget and
    // starved the positions request; older history is fetched by explicit
    // time windows (the Fills tab backfill).
    const requestedStart = startTime ?? (now - THIRTY_DAYS_MS);
    const requestedEnd = endTime ?? now;
    const clampedStartTime = Math.max(requestedStart, oldestAllowed);

    let incomplete = false;
    const allFills: HyperliquidFill[] = [];

    try {
      const promises: Promise<HyperliquidFill[]>[] = isInitialLoad
        ? [this.fetchRecentFills(address), this.fetchRecentFills(address, 'xyz')]
        : [
            this.fetchFillsForWindow(address, clampedStartTime, requestedEnd),
            this.fetchFillsForWindow(address, clampedStartTime, requestedEnd, 'xyz')
          ];

      const results = await Promise.allSettled(promises);

      for (const result of results) {
        if (result.status === 'fulfilled') {
          allFills.push(...result.value);
        } else {
          console.error('[Client] Fill fetch error:', result.reason);
          incomplete = true;
        }
      }
    } catch (error) {
      console.error('[Client] Unexpected error fetching trades:', error);
      incomplete = true;
    }

    const uniqueFills = new Map<string, HyperliquidFill>();
    let duplicateFillsRemoved = 0;
    for (const fill of allFills) {
      const key = this.fillKey(fill);
      if (!uniqueFills.has(key)) {
        uniqueFills.set(key, fill);
      } else {
        duplicateFillsRemoved++;
      }
    }

    // For initial load, return everything (including userFills data outside the
    // 30-day window so older history shows up immediately). For windowed loads
    // (Load More), restrict to the window so the frontend can accumulate.
    const fills = Array.from(uniqueFills.values())
      .filter(fill =>
        isInitialLoad
          ? fill.time <= requestedEnd
          : fill.time >= clampedStartTime && fill.time <= requestedEnd
      )
      .sort((a, b) => b.time - a.time);

    const trades = fills.map(fill => this.transformFill(fill));
    const hasMore = clampedStartTime > oldestAllowed;

    return { trades, hasMore, incomplete, duplicateFillsRemoved };
  }

  /** All fills for a wallet since `startTime`, both DEXes, deduped, oldest first. */
  async getFillsSince(address: string, startTime: number): Promise<HyperliquidFill[]> {
    const now = Date.now();
    const results = await Promise.allSettled([
      this.fetchFillsForWindow(address, startTime, now),
      this.fetchFillsForWindow(address, startTime, now, 'xyz')
    ]);

    const unique = new Map<string, HyperliquidFill>();
    for (const result of results) {
      if (result.status === 'fulfilled') {
        for (const fill of result.value) {
          unique.set(this.fillKey(fill), fill);
        }
      }
    }
    return Array.from(unique.values()).sort((a, b) => a.time - b.time);
  }

  private async fetchRecentFills(address: string, dex?: string): Promise<HyperliquidFill[]> {
    const body: Record<string, string> = {
      type: 'userFills',
      user: address
    };
    if (dex) {
      body.dex = dex;
    }

    const response = await this.fetchWithTimeout(`${API_URL}/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`userFills API error: ${response.status}`);
    }

    return response.json();
  }

  private async fetchFillsForWindow(
    address: string,
    startTime: number,
    endTime: number,
    dex?: string
  ): Promise<HyperliquidFill[]> {
    const allFills: HyperliquidFill[] = [];
    let currentStart = startTime;
    const maxIterations = 30;

    for (let i = 0; i < maxIterations; i++) {
      const body: Record<string, unknown> = {
        type: 'userFillsByTime',
        user: address,
        startTime: currentStart,
        endTime
      };
      if (dex) {
        body.dex = dex;
      }

      const response = await this.fetchWithTimeout(`${API_URL}/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        throw new Error(`userFillsByTime API error: ${response.status}`);
      }

      const text = await response.text();
      if (!text) break;

      let fills: HyperliquidFill[];
      try {
        fills = JSON.parse(text);
      } catch {
        break;
      }

      if (fills.length === 0) break;

      allFills.push(...fills);

      // If response has 2000 fills, paginate by advancing startTime
      if (fills.length >= 2000) {
        const latestTime = Math.max(...fills.map(f => f.time));
        currentStart = latestTime + 1;
      } else {
        break;
      }
    }

    return allFills;
  }

  transformPosition(pos: HyperliquidPosition, currentPriceStr?: string): Position {
    const size = parseFloat(pos.szi);
    const entryPrice = pos.entryPx ? parseFloat(pos.entryPx) : 0;
    const currentPrice = currentPriceStr ? parseFloat(currentPriceStr) : entryPrice;
    const unrealizedPnl = parseFloat(pos.unrealizedPnl);
    const marginUsed = parseFloat(pos.marginUsed);
    const liquidationPx = pos.liquidationPx ? parseFloat(pos.liquidationPx) : null;
    // Use returnOnEquity from API (e.g., 4.67 = +467% return)
    // This accounts for funding fees, giving accurate PnL percentage
    const roe = parseFloat(pos.returnOnEquity) || 0;
    const unrealizedPnlPercent = roe * 100;

    return {
      coin: pos.coin,
      size: Math.abs(size),
      entryPrice,
      currentPrice,
      unrealizedPnl,
      unrealizedPnlPercent,
      side: size >= 0 ? 'long' : 'short',
      leverage: pos.leverage.value,
      liquidationPrice: liquidationPx,
      marginUsed
    };
  }

  transformFill(fill: HyperliquidFill): Trade {
    return {
      id: `${fill.tid}`,
      coin: fill.coin,
      side: fill.side === 'B' ? 'buy' : 'sell',
      direction: fill.dir || '',
      size: parseFloat(fill.sz),
      price: parseFloat(fill.px),
      closedPnl: fill.closedPnl ? parseFloat(fill.closedPnl) : null,
      fee: parseFloat(fill.fee),
      timestamp: fill.time
    };
  }

  private fillKey(fill: HyperliquidFill): string {
    return `${fill.time}:${fill.coin}:${fill.tid}`;
  }
}
