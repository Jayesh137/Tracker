import type { HyperliquidFill } from '../types/index.js';

// Older than this when the alert goes out (e.g. caught up after the server
// slept) and the alert says how long ago it happened
const STALE_AFTER_MS = 2 * 60 * 1000;

export function shortenAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatPrice(price: number): string {
  if (price >= 1) {
    return '$' + price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  // Keep 4 significant digits on small coins ($0.003251, not $0.0033)
  return '$' + Number(price.toPrecision(4)).toString();
}

export function formatUsdCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${trimZeros((abs / 1e9).toFixed(2))}B`;
  if (abs >= 1e6) return `$${trimZeros((abs / 1e6).toFixed(2))}M`;
  if (abs >= 1e3) return `$${trimZeros((abs / 1e3).toFixed(1))}K`;
  return `$${abs.toFixed(0)}`;
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

function formatSignedUsd(value: number): string {
  return `${value >= 0 ? '+' : '-'}${formatUsdCompact(value)}`;
}

function formatAgo(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/**
 * One alert for one trade: every fill a wallet made in one coin and
 * direction during a burst (see TradeAlertBatcher). Reads like
 * "🟢 Loracle opened LONG ETH" / "$1.2M @ $3,421.5".
 *
 * Whether a trade opened, added to, reduced or fully closed a position comes
 * from the position before the first fill (startPosition) and after the last.
 */
export function formatTradeAlert(
  fills: HyperliquidFill[],
  walletLabel: string,
  now = Date.now()
): { title: string; body: string } {
  const sorted = [...fills].sort((a, b) => a.time - b.time || a.tid - b.tid);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const coin = first.coin;

  let size = 0;
  let notional = 0;
  let pnl = 0;
  let delta = 0;
  for (const fill of sorted) {
    const sz = parseFloat(fill.sz) || 0;
    size += sz;
    notional += sz * (parseFloat(fill.px) || 0);
    pnl += parseFloat(fill.closedPnl) || 0;
    delta += fill.side === 'B' ? sz : -sz;
  }
  const avgPx = size > 0 ? notional / size : 0;
  const start = parseFloat(first.startPosition) || 0;
  const end = start + delta;
  // Float sums of many fills rarely land on exactly 0
  const flat = Math.abs(end) <= Math.max(Math.abs(start), size) * 1e-9;

  const dir = (first.dir || '').toLowerCase();
  const liquidated = sorted.some(f => f.liquidation) || dir.includes('liquidat');
  const flipped = dir.includes('>');
  const isPerp = dir.includes('long') || dir.includes('short');
  const side = flipped
    ? (end > 0 ? 'LONG' : 'SHORT')
    : dir.includes('long') ? 'LONG' : 'SHORT';

  let title: string;
  const details: string[] = [];

  if (!isPerp) {
    // Spot trades (dir "Buy"/"Sell") have no position side
    title = `⚪ ${walletLabel} ${first.side === 'B' ? 'bought' : 'sold'} ${coin}`;
  } else if (liquidated) {
    title = `⚠️ ${walletLabel}'s ${side} ${coin} was liquidated`;
  } else {
    let action: string;
    if (flipped) action = 'flipped to';
    else if (dir.includes('open')) action = Math.abs(start) > 0 ? 'added to' : 'opened';
    else action = flat ? 'closed' : 'reduced';
    title = `${side === 'LONG' ? '🟢' : '🔴'} ${walletLabel} ${action} ${side} ${coin}`;

    if (action === 'added to' || action === 'flipped to') {
      details.push(`now ${formatUsdCompact(Math.abs(end) * avgPx)}`);
    } else if (action === 'reduced' && start !== 0) {
      details.push(`${Math.round((size / Math.abs(start)) * 100)}% of position`);
    }
  }

  if (pnl !== 0) details.push(`${formatSignedUsd(pnl)} PnL`);
  const age = now - last.time;
  if (age > STALE_AFTER_MS) details.push(formatAgo(age));

  const body = [`${formatUsdCompact(notional)} @ ${formatPrice(avgPx)}`, ...details].join(' · ');
  return { title, body };
}
