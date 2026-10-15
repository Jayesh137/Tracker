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
// Builder-deployed (HIP-3) perp DEXes each have their own clearinghouse.
// Positions poll only the DEXes a wallet actually uses; the set is
// rediscovered in the background and extended instantly by live fills.
const DEX_LIST_TTL_MS = 60 * 60 * 1000;
const ACTIVE_DEX_TTL_MS = 30 * 60 * 1000;
const FALLBACK_DEXES = ['xyz'];

export class HyperliquidClient {
  private dexList: { names: string[]; at: number } | null = null;
  private activeDexes = new Map<string, { dexes: Set<string>; at: number }>();
  private discovering = new Map<string, Promise<Set<string>>>();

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

  /** Record that a wallet traded on a builder DEX (coin "dex:COIN"). */
  noteFillCoin(address: string, coin: string): void {
    const sep = coin.indexOf(':');
    if (sep <= 0) return;
    const dex = coin.slice(0, sep);
    const key = address.toLowerCase();
    const entry = this.activeDexes.get(key);
    if (entry) entry.dexes.add(dex);
    else this.activeDexes.set(key, { dexes: new Set([dex]), at: 0 });
  }

  /** Discover a wallet's DEXes ahead of its first positions request. */
  prewarmDexes(address: string): void {
    void this.getActiveDexes(address).catch(() => {});
  }

  private async getPerpDexNames(): Promise<string[] | null> {
    if (this.dexList && Date.now() - this.dexList.at < DEX_LIST_TTL_MS) return this.dexList.names;
    try {
      const list = await this.postInfo<Array<{ name: string } | null>>({ type: 'perpDexs' });
      const names = list.filter((d): d is { name: string } => !!d?.name).map(d => d.name);
      this.dexList = { names, at: Date.now() };
      return names;
    } catch {
      return this.dexList?.names ?? null;
    }
  }

  /**
   * Builder DEXes to poll for this wallet. Only a never-seen wallet waits for
   * discovery; a stale set is served immediately and refreshed in background.
   */
  private async getActiveDexes(address: string): Promise<string[]> {
    const key = address.toLowerCase();
    const cached = this.activeDexes.get(key);
    const fresh = cached && cached.at > 0 && Date.now() - cached.at < ACTIVE_DEX_TTL_MS;
    if (fresh) return [...cached.dexes];

    let pending = this.discovering.get(key);
    if (!pending) {
      // Snapshot, so fills noted while discovery runs are recognised as new
      pending = this.discoverDexes(address, cached ? new Set(cached.dexes) : undefined)
        .finally(() => this.discovering.delete(key));
      this.discovering.set(key, pending);
    }
    if (cached && cached.at > 0) {
      pending.catch(() => {});
      return [...cached.dexes];
    }
    return [...(await pending)];
  }

  private async discoverDexes(address: string, known?: Set<string>): Promise<Set<string>> {
    const key = address.toLowerCase();
    const names = await this.getPerpDexNames();
    if (!names) {
      // DEX list unavailable: keep today's behaviour and retry next time
      return new Set([...(known ?? []), ...FALLBACK_DEXES]);
    }

    const states = await Promise.all(names.map(dex =>
      this.postInfo<HyperliquidClearinghouseState>({ type: 'clearinghouseState', user: address, dex })
        .then(state => ({ dex, state }))
        .catch(() => ({ dex, state: null }))
    ));

    const active = new Set<string>();
    for (const { dex, state } of states) {
      if (!state) {
        // Couldn't check (e.g. rate limited): keep polling what we already knew
        if (known?.has(dex) || FALLBACK_DEXES.includes(dex)) active.add(dex);
        continue;
      }
      const value = parseFloat(state.marginSummary?.accountValue ?? '0') || 0;
      if (state.assetPositions?.length || value > 0) active.add(dex);
    }
    // Fills seen while discovery was running
    for (const dex of this.activeDexes.get(key)?.dexes ?? []) {
      if (!known?.has(dex)) active.add(dex);
    }
    this.activeDexes.set(key, { dexes: active, at: Date.now() });
    return active;
  }

  async getPositions(address: string): Promise<PositionsResponse> {
    const dexes = await this.getActiveDexes(address);

    // Main DEX + the wallet's builder DEXes, their prices, spot balances and
    // Hyperliquid's own portfolio total, all in parallel
    const [defaultResponse, dexStates, defaultMids, dexMids, spotState, portfolio] = await Promise.all([
      this.fetchWithTimeout(`${API_URL}/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'clearinghouseState',
          user: address
        })
      }),
      Promise.all(dexes.map(dex =>
        this.postInfo<HyperliquidClearinghouseState>({ type: 'clearinghouseState', user: address, dex })
          .catch(() => null)
      )),
      this.getAllMids().catch(() => ({})),
      Promise.all(dexes.map(dex => this.getAllMids(dex).catch(() => ({})))),
      this.postInfo<HyperliquidSpotState>({ type: 'spotClearinghouseState', user: address }).catch(() => null),
      this.postInfo<HyperliquidPortfolio>({ type: 'portfolio', user: address }).catch(() => null)
    ]);

    const mids: Record<string, string> = Object.assign({}, defaultMids, ...dexMids);

    if (!defaultResponse.ok) {
      throw new Error(`Hyperliquid API error: ${defaultResponse.status}`);
    }

    const defaultData: HyperliquidClearinghouseState = await defaultResponse.json();
    const positions = this.openPositions(defaultData, mids);

    // Perp account across all polled DEXes. "Available" uses the API's
    // withdrawable (accountValue - marginUsed goes negative on leveraged
    // cross positions).
    let perpValue = parseFloat(defaultData.marginSummary.accountValue) || 0;
    let totalMarginUsed = parseFloat(defaultData.marginSummary.totalMarginUsed) || 0;
    let withdrawable = parseFloat(defaultData.withdrawable ?? '') || 0;

    // A builder DEX failing shouldn't blank the whole view
    for (const state of dexStates) {
      if (!state) continue;
      positions.push(...this.openPositions(state, mids));
      if (state.marginSummary) {
        perpValue += parseFloat(state.marginSummary.accountValue) || 0;
        totalMarginUsed += parseFloat(state.marginSummary.totalMarginUsed) || 0;
        withdrawable += parseFloat(state.withdrawable ?? '') || 0;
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

    return { positions, account };
  }

  private openPositions(state: HyperliquidClearinghouseState, mids: Record<string, string>): Position[] {
    return (state.assetPositions ?? [])
      .filter(ap => parseFloat(ap.position.szi) !== 0)
      .map(ap => this.transformPosition(ap.position, mids[ap.position.coin]));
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

    // Fills endpoints have no `dex` parameter: one call returns fills from
    // every perp DEX (HIP-3 coins arrive prefixed, e.g. "xyz:NVDA").
    // Initial load (no params): only userFills — the latest ~2000 fills. Paging the last 30 days as well cost very
    // active wallets most of Hyperliquid's per-minute weight budget and
    // starved the positions request; older history is fetched by explicit
    // time windows (the Fills tab backfill).
    const requestedStart = startTime ?? (now - THIRTY_DAYS_MS);
    const requestedEnd = endTime ?? now;
    const clampedStartTime = Math.max(requestedStart, oldestAllowed);

    let incomplete = false;
    const allFills: HyperliquidFill[] = [];

    try {
      const promises: Promise<HyperliquidFill[]>[] = [
        isInitialLoad
          ? this.fetchRecentFills(address)
          : this.fetchFillsForWindow(address, clampedStartTime, requestedEnd)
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

  /**
   * All fills for a wallet since `startTime` (every perp DEX), deduped,
   * oldest first. Throws if Hyperliquid fails so callers don't mistake an
   * outage for "no new fills".
   */
  async getFillsSince(address: string, startTime: number): Promise<HyperliquidFill[]> {
    const fills = await this.fetchFillsForWindow(address, startTime, Date.now());
    const unique = new Map<string, HyperliquidFill>();
    for (const fill of fills) {
      unique.set(this.fillKey(fill), fill);
    }
    return Array.from(unique.values()).sort((a, b) => a.time - b.time);
  }

  private async fetchRecentFills(address: string): Promise<HyperliquidFill[]> {
    // aggregateByTime merges the partial fills of one taker order into one fill
    // (VWAP price; size, PnL and fee summed; startPosition from before the
    // order). A market order sweeping the book is one fill instead of hundreds,
    // so a 2000-fill page reaches far further back and costs far less weight
    // (fill requests weigh more per 20 fills returned).
    const body = { type: 'userFills', user: address, aggregateByTime: true };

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
    endTime: number
  ): Promise<HyperliquidFill[]> {
    const allFills: HyperliquidFill[] = [];
    let currentStart = startTime;
    const maxIterations = 30;

    for (let i = 0; i < maxIterations; i++) {
      const body = {
        type: 'userFillsByTime',
        user: address,
        startTime: currentStart,
        endTime,
        aggregateByTime: true
      };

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
