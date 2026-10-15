import type { HyperliquidFill } from '../types/index.js';

type FlushFn = (wallet: string, fills: HyperliquidFill[]) => void | Promise<void>;

// One order can fill hundreds of times and traders often split a trade into
// many orders seconds apart; alerting per fill sent 50-1,450 notifications a
// day per tracked wallet for ~3-6 actual trades. A batch closes once its
// coin/direction goes quiet, but never waits longer than MAX_HOLD_MS.
const QUIET_MS = 5_000;
const MAX_HOLD_MS = 30_000;

interface Batch {
  wallet: string;
  fills: HyperliquidFill[];
  firstAt: number;
  timer: ReturnType<typeof setTimeout>;
}

/** Groups a wallet's fills per coin and direction into one alert per trade. */
export class TradeAlertBatcher {
  private batches = new Map<string, Batch>();

  constructor(
    private onFlush: FlushFn,
    private quietMs = QUIET_MS,
    private maxHoldMs = MAX_HOLD_MS
  ) {}

  add(wallet: string, fill: HyperliquidFill): void {
    const key = `${wallet.toLowerCase()}|${fill.coin}|${fill.dir}`;
    const now = Date.now();
    let batch = this.batches.get(key);
    if (batch) {
      clearTimeout(batch.timer);
      batch.fills.push(fill);
    } else {
      batch = { wallet, fills: [fill], firstAt: now, timer: undefined as never };
      this.batches.set(key, batch);
    }
    const wait = Math.max(0, Math.min(this.quietMs, batch.firstAt + this.maxHoldMs - now));
    batch.timer = setTimeout(() => void this.flush(key), wait);
  }

  /** Send everything pending now (shutdown). */
  async flushAll(): Promise<void> {
    await Promise.all([...this.batches.keys()].map(key => this.flush(key)));
  }

  private async flush(key: string): Promise<void> {
    const batch = this.batches.get(key);
    if (!batch) return;
    this.batches.delete(key);
    clearTimeout(batch.timer);
    try {
      await this.onFlush(batch.wallet, batch.fills);
    } catch (error) {
      console.error('[Alerts] Failed to send trade alert:', error);
    }
  }
}
