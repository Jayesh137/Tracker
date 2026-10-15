import { writable } from 'svelte/store';
import { getApiToken } from '../api/client';
import { ingestLiveTrade } from './trades';
import { loadPositions } from './positions';
import type { Trade } from '../types';

export const streamConnected = writable(false);

let eventSource: EventSource | null = null;
let currentAddress: string | null = null;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let positionsRefresh: ReturnType<typeof setTimeout> | null = null;

// A trade arrives as a burst of fills and events. Refresh positions once per
// burst window, not per message: each refresh costs ~30 of Hyperliquid's
// shared 1200/min weight budget, and per-fill refreshes could exhaust it.
const POSITIONS_REFRESH_DELAY_MS = 3_000;

function refreshPositionsSoon() {
  if (positionsRefresh) return;
  positionsRefresh = setTimeout(() => {
    positionsRefresh = null;
    if (currentAddress) loadPositions(currentAddress).catch(() => {});
  }, POSITIONS_REFRESH_DELAY_MS);
}

function clearReconnect() {
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }
}

function scheduleReconnect() {
  clearReconnect();
  const delay = Math.min(1000 * Math.pow(2, Math.min(reconnectAttempts, 6)), 30_000);
  reconnectAttempts++;
  reconnectTimeout = setTimeout(() => {
    if (currentAddress) connectStream(currentAddress);
  }, delay);
}

export function connectStream(address: string) {
  disconnectStream();
  currentAddress = address.toLowerCase();

  try {
    // EventSource can't set headers, so the token rides as a query param
    const token = getApiToken();
    const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
    eventSource = new EventSource(`/api/stream?address=${encodeURIComponent(currentAddress)}${tokenParam}`);
  } catch {
    scheduleReconnect();
    return;
  }

  eventSource.addEventListener('connected', () => {
    streamConnected.set(true);
    reconnectAttempts = 0;
  });

  eventSource.addEventListener('fill', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { wallet: string; trade: Trade };
      // Only ingest if it matches the currently selected wallet
      if (data.wallet?.toLowerCase() === currentAddress) {
        ingestLiveTrade(data.trade);
        // Position sizes change on fills
        refreshPositionsSoon();
      }
    } catch {}
  });

  eventSource.addEventListener('wallet-event', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { wallet: string };
      if (data.wallet?.toLowerCase() === currentAddress) {
        refreshPositionsSoon();
      }
    } catch {}
  });

  eventSource.onerror = () => {
    streamConnected.set(false);
    eventSource?.close();
    eventSource = null;
    if (currentAddress) scheduleReconnect();
  };
}

export function disconnectStream() {
  clearReconnect();
  if (positionsRefresh) {
    clearTimeout(positionsRefresh);
    positionsRefresh = null;
  }
  reconnectAttempts = 0;
  streamConnected.set(false);
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}
