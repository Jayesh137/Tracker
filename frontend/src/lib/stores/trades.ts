import { writable, get } from 'svelte/store';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { api } from '../api/client';
import { soundEnabled, playAlertSound } from '../utils/sound';
import { isWalletMuted } from './wallets';
import type { Trade } from '../types';

const CACHE_KEY = (address: string) => `hl-trades-${address.toLowerCase()}`;
// v2: the backend serves aggregated fills (one per taker order); v1 caches
// hold the raw partial fills and would double-count if merged with them.
const CACHE_VERSION = 2;
const MAX_CACHED_FILLS = 50000;
// The backend serves at most 2 years (and Hyperliquid only keeps a wallet's
// ~10k most recent fills), so history is fetched as ONE request the backend
// pages through sequentially. Parallel 30-day windows used to trip
// Hyperliquid's rate limit and starve the positions request.
const HISTORY_LIMIT_MS = 2 * 365 * 24 * 60 * 60 * 1000;

interface CacheEntry {
  v: number;
  trades: Trade[];
  oldestFetched: number; // timestamp we have backfilled to
  cachedAt: number;
}

export const trades = writable<Trade[]>([]);
export const tradesLoading = writable(false);
export const tradesBackfilling = writable(false);
export const tradesLoadingMore = writable(false);
export const tradesHasMore = writable(false);
export const tradesError = writable<string | null>(null);

let lastKnownTradeId: string | null = null;
let isFirstLoad = true;
let currentAddress: string | null = null;

// A muted wallet stays quiet in the open app too
function beepAllowed(): boolean {
  return get(soundEnabled) && !(currentAddress && isWalletMuted(currentAddress));
}
let oldestFetched: number | null = null; // earliest time we've fetched up to
let loadGeneration = 0;
// History backfill is only worth its Hyperliquid rate-limit cost while the
// Fills tab is open; FillsList flips this on mount/unmount.
let historyWanted = false;
let historyStarted = false;

async function readCache(address: string): Promise<CacheEntry | null> {
  try {
    const entry = await idbGet<CacheEntry>(CACHE_KEY(address));
    if (entry && entry.v === CACHE_VERSION && Array.isArray(entry.trades)) return entry;
  } catch {}
  return null;
}

async function writeCache(address: string): Promise<void> {
  if (!address) return;
  try {
    const all = get(trades);
    // Cap cache so IDB doesn't balloon for very active wallets
    const capped = all.length > MAX_CACHED_FILLS ? all.slice(0, MAX_CACHED_FILLS) : all;
    const entry: CacheEntry = {
      v: CACHE_VERSION,
      trades: capped,
      oldestFetched: oldestFetched ?? Date.now(),
      cachedAt: Date.now()
    };
    await idbSet(CACHE_KEY(address), entry);
  } catch {}
}

function mergeAndSet(newTrades: Trade[]): { added: number } {
  if (newTrades.length === 0) return { added: 0 };
  const existing = get(trades);
  const map = new Map<string, Trade>();
  for (const t of existing) map.set(t.id, t);
  let added = 0;
  for (const t of newTrades) {
    if (!map.has(t.id)) {
      map.set(t.id, t);
      added++;
    }
  }
  if (added === 0) return { added: 0 };
  const merged = Array.from(map.values()).sort((a, b) => b.timestamp - a.timestamp);
  trades.set(merged);
  return { added };
}

export async function loadTrades(address: string) {
  if (isFirstLoad) tradesLoading.set(true);
  tradesError.set(null);
  currentAddress = address;
  const thisGeneration = loadGeneration;

  // Hydrate from cache instantly
  if (isFirstLoad) {
    const cached = await readCache(address);
    if (thisGeneration !== loadGeneration) return;
    if (cached && cached.trades.length > 0) {
      trades.set(cached.trades);
      oldestFetched = cached.oldestFetched;
      lastKnownTradeId = cached.trades[0].id;
      tradesLoading.set(false);
    }
  }

  try {
    const result = await api.getTrades(address);
    if (thisGeneration !== loadGeneration) return;

    if (!isFirstLoad && result.trades.length > 0) {
      const newestTradeId = result.trades[0].id;
      if (lastKnownTradeId && newestTradeId !== lastKnownTradeId && beepAllowed()) {
        playAlertSound();
      }
    }

    const { added } = mergeAndSet(result.trades);
    if (result.trades.length > 0) {
      lastKnownTradeId = get(trades)[0]?.id ?? null;
    }

    if (isFirstLoad) {
      // Backfill the rest of the available history in the background
      const earliestKnown = result.trades.length > 0
        ? Math.min(...result.trades.map(t => t.timestamp))
        : Date.now();
      oldestFetched = Math.min(oldestFetched ?? earliestKnown, earliestKnown);
      tradesHasMore.set(result.hasMore);
      isFirstLoad = false;
      void writeCache(address);
      if (historyWanted) startHistory(thisGeneration);
    } else if (added > 0) {
      void writeCache(address);
    }
  } catch (e: any) {
    if (thisGeneration !== loadGeneration) return;
    if (get(trades).length === 0) {
      tradesError.set(e.message);
    }
  } finally {
    if (thisGeneration === loadGeneration) tradesLoading.set(false);
  }
}

function startHistory(generation: number) {
  if (historyStarted) return;
  historyStarted = true;
  void backfillHistory(generation);
}

/** Called by the Fills tab: fetch older history once the first page is in. */
export function setHistoryWanted(wanted: boolean) {
  historyWanted = wanted;
  if (wanted && !isFirstLoad && currentAddress) startHistory(loadGeneration);
}

async function backfillHistory(generation: number) {
  const address = currentAddress;
  if (!address) return;
  const target = Date.now() - HISTORY_LIMIT_MS;
  const from = oldestFetched ?? Date.now();
  if (from <= target) {
    tradesBackfilling.set(false);
    tradesHasMore.set(false);
    return;
  }

  tradesBackfilling.set(true);
  try {
    const result = await api.getTrades(address, target, from - 1);
    if (generation !== loadGeneration) return;
    mergeAndSet(result.trades);
    oldestFetched = target;
    tradesHasMore.set(false);
    void writeCache(address);
  } catch {
    // Keep what we have; "Load older fills" stays visible to retry
  } finally {
    if (generation === loadGeneration) tradesBackfilling.set(false);
  }
}

// Manual "Load older" — retries the history backfill if it failed
export async function loadMoreTrades() {
  if (!currentAddress || get(tradesLoadingMore) || get(tradesBackfilling)) return;
  tradesLoadingMore.set(true);
  const thisGeneration = loadGeneration;
  try {
    await backfillHistory(thisGeneration);
  } finally {
    if (thisGeneration === loadGeneration) tradesLoadingMore.set(false);
  }
}

// One beep per trade, not per fill of it
const SOUND_GAP_MS = 5_000;
let lastSoundAt = 0;

// Called by SSE when a new fill arrives in real-time
export function ingestLiveTrade(trade: Trade): void {
  const { added } = mergeAndSet([trade]);
  if (added > 0) {
    if (beepAllowed() && Date.now() - lastSoundAt > SOUND_GAP_MS) {
      lastSoundAt = Date.now();
      playAlertSound();
    }
    if (currentAddress) void writeCache(currentAddress);
    lastKnownTradeId = get(trades)[0]?.id ?? null;
  }
}

export function resetTradesState() {
  loadGeneration++;
  lastKnownTradeId = null;
  isFirstLoad = true;
  historyStarted = false;
  currentAddress = null;
  oldestFetched = null;
  trades.set([]);
  tradesHasMore.set(false);
  tradesError.set(null);
  tradesBackfilling.set(false);
  tradesLoadingMore.set(false);
}
