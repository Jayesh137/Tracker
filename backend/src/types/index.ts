// Hyperliquid API types
export interface HyperliquidFill {
  coin: string;
  px: string;
  sz: string;
  side: 'B' | 'A';
  time: number;
  startPosition: string;
  dir: string;
  closedPnl: string;
  hash: string;
  oid: number;
  crossed: boolean;
  fee: string;
  tid: number;
  /** Present when the fill was part of a liquidation */
  liquidation?: { liquidatedUser?: string; markPx: string | number; method: string };
}

export interface HyperliquidPosition {
  coin: string;
  entryPx: string | null;
  leverage: { type: string; value: number };
  liquidationPx: string | null;
  marginUsed: string;
  maxTradeSzs: [string, string];
  positionValue: string;
  returnOnEquity: string;
  szi: string;
  unrealizedPnl: string;
}

export interface HyperliquidClearinghouseState {
  assetPositions: Array<{
    position: HyperliquidPosition;
    type: string;
  }>;
  marginSummary: {
    accountValue: string;
    totalMarginUsed: string;
    totalNtlPos: string;
    totalRawUsd: string;
  };
  withdrawable?: string;
}

export interface HyperliquidSpotBalance {
  coin: string;
  token: number;
  total: string;
  hold: string;
  entryNtl: string;
}

export interface HyperliquidSpotState {
  balances: HyperliquidSpotBalance[];
}

/** `portfolio` info response: [period, history] pairs; values are strings. */
export type HyperliquidPortfolio = Array<[
  string,
  { accountValueHistory: Array<[number, string]>; pnlHistory: Array<[number, string]>; vlm: string }
]>;

// App types
export interface AccountSummary {
  accountValue: number;
  totalMarginUsed: number;
  availableBalance: number;
}

export interface PositionsResponse {
  positions: Position[];
  account: AccountSummary;
}

export interface Position {
  coin: string;
  size: number;
  entryPrice: number;
  currentPrice: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  side: 'long' | 'short';
  leverage: number;
  liquidationPrice: number | null;
  marginUsed: number;
}

export interface Trade {
  id: string;
  coin: string;
  side: 'buy' | 'sell';
  direction: string; // "Open Long", "Open Short", "Close Long", "Close Short", or ""
  size: number;
  price: number;
  closedPnl: number | null;
  fee: number;
  timestamp: number;
}

export interface TradesResponse {
  trades: Trade[];
  hasMore: boolean;
  incomplete: boolean;
  duplicateFillsRemoved?: number;
}

export interface PushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface Wallet {
  address: string;
  name: string;
  /** Push alerts for this wallet are silenced until this time (ms epoch) */
  mutedUntil?: number;
}

/** A mute that never expires on its own (largest valid Date) */
export const MUTE_FOREVER = 8.64e15;

export function isWalletMuted(wallet: Wallet | undefined, now = Date.now()): boolean {
  return !!wallet?.mutedUntil && wallet.mutedUntil > now;
}

export interface LastFillMarker {
  time: number;
  tids: number[];
}

export interface Store {
  wallets: Wallet[];
  pushSubscriptions: PushSubscription[];
  settings: {
    notificationsEnabled: boolean;
  };
  lastFills?: Record<string, LastFillMarker>;
}

export interface IStorage {
  load(): Promise<void>;
  getWallets(): Wallet[];
  addWallet(address: string, name: string): Promise<void>;
  removeWallet(address: string): Promise<void>;
  updateWalletName(address: string, name: string): Promise<void>;
  /** `until` in ms epoch; null unmutes */
  setWalletMute(address: string, until: number | null): Promise<void>;
  getPushSubscriptions(): PushSubscription[];
  addPushSubscription(subscription: PushSubscription): Promise<void>;
  removePushSubscription(endpoint: string): Promise<void>;
  getSettings(): { notificationsEnabled: boolean };
  getLastFills(): Record<string, LastFillMarker>;
  setLastFill(wallet: string, marker: LastFillMarker): void;
}
