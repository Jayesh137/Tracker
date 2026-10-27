import { writable, derived, get } from 'svelte/store';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { api } from '../api/client';
import { pinnedWalletSet, togglePinnedWallet as togglePinnedPreference } from './preferences';
import type { Wallet } from '../types';

// The backend is the source of truth for the wallet list.
// IndexedDB only caches the last server response for instant display.
const WALLETS_IDB_KEY = 'hl-tracker-wallets';
const SELECTED_IDB_KEY = 'hl-tracker-selected-wallet';

async function cacheWallets(walletsData: Wallet[]): Promise<void> {
  try {
    await idbSet(WALLETS_IDB_KEY, walletsData);
  } catch (e) {
    console.warn('[Wallets] Failed to cache wallets:', e);
  }
}

async function readCachedWallets(): Promise<Wallet[]> {
  try {
    const stored = await idbGet<Wallet[]>(WALLETS_IDB_KEY);
    if (Array.isArray(stored)) return stored;
  } catch (e) {
    console.warn('[Wallets] Failed to read wallet cache:', e);
  }
  return [];
}

async function saveSelectedWallet(wallet: Wallet): Promise<void> {
  try {
    await idbSet(SELECTED_IDB_KEY, wallet.address);
  } catch (e) {
    console.warn('[Wallets] Failed to save selected wallet:', e);
  }
}

async function readSelectedAddress(): Promise<string | null> {
  try {
    return (await idbGet<string>(SELECTED_IDB_KEY)) ?? null;
  } catch {
    return null;
  }
}

const DEFAULT_WALLET_ORDER = ['ezekiel', 'loracle'];

function walletPriority(wallet: Wallet): number {
  const name = (wallet.name || '').trim().toLowerCase();
  const index = DEFAULT_WALLET_ORDER.indexOf(name);
  return index === -1 ? DEFAULT_WALLET_ORDER.length : index;
}

export function sortWallets(list: Wallet[]): Wallet[] {
  const pinned = get(pinnedWalletSet);
  return [...list].sort((a, b) => {
    const aPriority = walletPriority(a);
    const bPriority = walletPriority(b);
    if (aPriority !== bPriority) return aPriority - bPriority;

    const aPinned = pinned.has(a.address.toLowerCase()) ? 0 : 1;
    const bPinned = pinned.has(b.address.toLowerCase()) ? 0 : 1;
    if (aPinned !== bPinned) return aPinned - bPinned;
    return (a.name || a.address).localeCompare(b.name || b.address);
  });
}

export const wallets = writable<Wallet[]>([]);
export const selectedWallet = writable<Wallet | null>(null);
export const isLoading = writable(false);
export const error = writable<string | null>(null);

export const hasWallets = derived(wallets, $wallets => $wallets.length > 0);

function setWallets(list: Wallet[]): Wallet[] {
  const sorted = sortWallets(list);
  wallets.set(sorted);
  void cacheWallets(sorted);
  return sorted;
}

// Wallet to show once the list contains it: the one a tapped alert is about,
// else the one viewed last time
let requestedAddress: string | null = null;

/** Show this wallet now, or as soon as the wallet list has loaded. */
export function openWallet(address: string): void {
  requestedAddress = address.toLowerCase();
  ensureSelection(get(wallets));
}

function ensureSelection(list: Wallet[]): void {
  const requested = requestedAddress
    ? list.find(w => w.address.toLowerCase() === requestedAddress)
    : undefined;
  if (requested) {
    requestedAddress = null;
    selectedWallet.set(requested);
    return;
  }
  selectedWallet.update(current => {
    if (current && list.some(w => w.address === current.address)) return current;
    return list[0] ?? null;
  });
}

export async function loadWallets() {
  isLoading.set(true);
  error.set(null);

  // A wallet requested meanwhile (alert link) beats the remembered one
  const remembered = await readSelectedAddress();
  requestedAddress ??= remembered;

  // Instant paint from cache while the server responds
  const cached = sortWallets(await readCachedWallets());
  if (cached.length > 0) {
    wallets.set(cached);
    ensureSelection(cached);
  }

  try {
    const remote = setWallets(await api.getWallets());
    ensureSelection(remote);
    requestedAddress = null; // not tracked any more
  } catch (e: any) {
    // Offline / server asleep: keep showing the cache
    if (cached.length === 0) {
      error.set(e.message);
    }
  } finally {
    isLoading.set(false);
  }
}

export async function addWallet(address: string, name: string) {
  error.set(null);

  const normalizedAddress = address.toLowerCase();
  if (get(wallets).some(w => w.address.toLowerCase() === normalizedAddress)) {
    error.set('Wallet already exists');
    return false;
  }

  try {
    await api.addWallet(address, name);
  } catch (e: any) {
    error.set(e.message);
    return false;
  }

  const newWallet: Wallet = { address: normalizedAddress, name };
  setWallets([...get(wallets), newWallet]);
  selectedWallet.set(newWallet);
  return true;
}

export async function removeWallet(address: string) {
  error.set(null);

  const normalizedAddress = address.toLowerCase();
  try {
    await api.removeWallet(address);
  } catch (e: any) {
    error.set(e.message);
    return false;
  }

  const updated = setWallets(get(wallets).filter(w => w.address.toLowerCase() !== normalizedAddress));
  ensureSelection(updated);
  return true;
}

export async function renameWallet(address: string, name: string) {
  error.set(null);

  const normalizedAddress = address.toLowerCase();
  try {
    await api.renameWallet(address, name);
  } catch (e: any) {
    error.set(e.message);
    return false;
  }

  setWallets(get(wallets).map(w =>
    w.address.toLowerCase() === normalizedAddress ? { ...w, name } : w
  ));
  selectedWallet.update(current =>
    current?.address.toLowerCase() === normalizedAddress ? { ...current, name } : current
  );
  return true;
}

/** Matches the backend's MUTE_FOREVER (largest valid Date) */
export const MUTE_FOREVER = 8.64e15;

export function isMuted(wallet: Wallet | null | undefined, now = Date.now()): boolean {
  return !!wallet?.mutedUntil && wallet.mutedUntil > now;
}

export function isWalletMuted(address: string): boolean {
  const normalized = address.toLowerCase();
  return isMuted(get(wallets).find(w => w.address.toLowerCase() === normalized));
}

/** "Muted · 2h 15m left", "Muted" for an open-ended mute, null when not muted */
export function muteStatus(wallet: Wallet, now = Date.now()): string | null {
  if (!isMuted(wallet, now)) return null;
  const left = wallet.mutedUntil! - now;
  if (left > 365 * 86_400_000) return 'Muted';
  const minutes = Math.ceil(left / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = days > 0 ? [`${days}d`, hours && `${hours}h`] : [hours && `${hours}h`, `${mins}m`];
  return `Muted · ${parts.filter(Boolean).join(' ')} left`;
}

/** Silence a wallet's alerts until `until` (ms epoch); null unmutes. */
export async function muteWallet(address: string, until: number | null) {
  const normalizedAddress = address.toLowerCase();
  let mutedUntil: number | null;
  try {
    ({ mutedUntil } = await api.muteWallet(address, until));
  } catch (e: any) {
    error.set(e.message);
    return false;
  }

  const apply = (w: Wallet): Wallet => {
    if (w.address.toLowerCase() !== normalizedAddress) return w;
    const { mutedUntil: _, ...rest } = w;
    return mutedUntil ? { ...rest, mutedUntil } : rest;
  };
  setWallets(get(wallets).map(apply));
  selectedWallet.update(current => current && apply(current));
  return true;
}

export async function togglePinnedWallet(address: string) {
  togglePinnedPreference(address);
  setWallets(get(wallets));
}

// Remember the selected wallet for next launch. Skips the store's initial
// null, which used to delete the saved choice before it could be read.
selectedWallet.subscribe(wallet => {
  if (wallet) void saveSelectedWallet(wallet);
});
