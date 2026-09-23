import { writable, get } from 'svelte/store';
import { api } from '../api/client';
import { toast } from './toast';
import { summarizeChanges } from '../utils/positionChanges';
import type { Position, AccountSummary } from '../types';

export const positions = writable<Position[]>([]);
export const accountSummary = writable<AccountSummary | null>(null);
export const positionsLoading = writable(false);
export const positionsError = writable<string | null>(null);
export const positionChanges = writable<string[]>([]);
export const positionsLastUpdated = writable<number | null>(null);

let consecutiveFailures = 0;
let previousByAddress = new Map<string, Position[]>();
const accountByAddress = new Map<string, AccountSummary>();
let currentAddress: string | null = null;
let generation = 0;

export async function loadPositions(address: string) {
  const normalized = address.toLowerCase();
  // Discard responses that arrive after the user switched wallets
  if (normalized !== currentAddress) {
    currentAddress = normalized;
    generation++;
    // Never show the previous wallet's data under the new name: show this
    // wallet's last snapshot instantly (or the skeleton) while fetching.
    positions.set(previousByAddress.get(normalized) ?? []);
    accountSummary.set(accountByAddress.get(normalized) ?? null);
    positionChanges.set([]);
    positionsError.set(null);
  }
  const thisGeneration = generation;

  positionsLoading.set(true);
  positionsError.set(null);

  try {
    const data = await api.getPositions(address);
    if (thisGeneration !== generation) return;
    const previous = previousByAddress.get(normalized) || [];
    positionChanges.set(previous.length > 0 ? summarizeChanges(previous, data.positions) : []);
    previousByAddress.set(normalized, data.positions);
    positions.set(data.positions);
    accountSummary.set(data.account);
    accountByAddress.set(normalized, data.account);
    positionsLastUpdated.set(Date.now());
    consecutiveFailures = 0;
  } catch (e: any) {
    if (thisGeneration !== generation) return;
    positionsError.set(e.message);
    consecutiveFailures++;
    // Only surface a toast on the first transient failure or a sustained outage
    if (consecutiveFailures === 1 || consecutiveFailures % 5 === 0) {
      // Don't spam if we already have data from a prior successful load
      if (get(positions).length === 0) {
        toast.error(`Couldn't load positions: ${e.message}`);
      }
    }
  } finally {
    if (thisGeneration === generation) positionsLoading.set(false);
  }
}
