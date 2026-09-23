<script lang="ts">
  import FillGroup from './FillGroup.svelte';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import * as InputGroup from '$lib/components/ui/input-group';
  import * as Empty from '$lib/components/ui/empty';
  import { Button } from '$lib/components/ui/button';
  import { SegmentedIndicator } from '$lib/components/ui/segmented';
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';
  import LoaderIcon from '@lucide/svelte/icons/loader-circle';
  import ReceiptIcon from '@lucide/svelte/icons/receipt-text';
  import CloudAlertIcon from '@lucide/svelte/icons/cloud-alert';
  import type { Trade } from '../types';

  export let fills: Trade[] = [];
  export let loading: boolean = false;
  export let backfilling: boolean = false;
  export let loadingMore: boolean = false;
  export let hasMore: boolean = false;
  export let incomplete: boolean = false;
  export let error: string | null = null;
  export let onLoadMore: (() => void) | null = null;

  type FilterMode = 'all' | 'opens' | 'closes' | 'profitable' | 'large';
  const FILTERS: { value: FilterMode; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'opens', label: 'Opens' },
    { value: 'closes', label: 'Closes' },
    { value: 'profitable', label: 'Wins' },
    { value: 'large', label: 'Large' }
  ];
  let filterMode: FilterMode = 'all';
  $: filterIndex = FILTERS.findIndex(f => f.value === filterMode);
  let coinFilter = '';

  // Debounce coin typing â€” filtering/grouping runs over the full history
  let coinFilterInput = '';
  let coinFilterTimeout: ReturnType<typeof setTimeout>;
  $: {
    clearTimeout(coinFilterTimeout);
    const next = coinFilterInput;
    coinFilterTimeout = setTimeout(() => { coinFilter = next; }, 200);
  }

  // Render a window of day sections, not years of DOM (iPhone 8)
  const INITIAL_DAYS = 14;
  const DAYS_INCREMENT = 30;
  let visibleDays = INITIAL_DAYS;

  interface CoinGroup {
    coin: string;
    direction: string;
    fills: Trade[];
    latestTimestamp: number;
  }

  interface DaySection {
    label: string;
    dateKey: string;
    fills: Trade[];
    coinGroups: CoinGroup[];
  }

  $: filteredFills = applyFilters(fills, filterMode, coinFilter);
  $: daySections = groupByDay(filteredFills);
  $: visibleSections = daySections.slice(0, visibleDays);
  $: hiddenDayCount = daySections.length - visibleSections.length;

  // Reset the window when the filters change
  $: filterKey = `${filterMode}|${coinFilter}`;
  $: if (filterKey) visibleDays = INITIAL_DAYS;

  function getDayLabel(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const fillDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());

    if (fillDate.getTime() === today.getTime()) return 'Today';
    if (fillDate.getTime() === yesterday.getTime()) return 'Yesterday';
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: fillDate.getFullYear() !== today.getFullYear() ? 'numeric' : undefined
    });
  }

  function getDateKey(timestamp: number): string {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }

  function groupByCoin(items: Trade[]): CoinGroup[] {
    const grouped = new Map<string, Trade[]>();
    for (const f of items) {
      const direction = f.direction || (f.side === 'buy' ? 'Buy' : 'Sell');
      const key = `${f.coin}|${direction}`;
      const existing = grouped.get(key) || [];
      existing.push(f);
      grouped.set(key, existing);
    }
    return Array.from(grouped.entries())
      .map(([key, fs]) => ({
        coin: fs[0].coin,
        direction: key.split('|')[1],
        fills: fs.sort((a, b) => b.timestamp - a.timestamp),
        latestTimestamp: Math.max(...fs.map(f => f.timestamp))
      }))
      .sort((a, b) => b.latestTimestamp - a.latestTimestamp);
  }

  function groupByDay(items: Trade[]): DaySection[] {
    const dayMap = new Map<string, Trade[]>();
    for (const f of items) {
      const key = getDateKey(f.timestamp);
      const existing = dayMap.get(key) || [];
      existing.push(f);
      dayMap.set(key, existing);
    }
    return Array.from(dayMap.entries())
      .map(([dateKey, dayFills]) => {
        const sorted = dayFills.sort((a, b) => b.timestamp - a.timestamp);
        return {
          label: getDayLabel(sorted[0].timestamp),
          dateKey,
          fills: sorted,
          coinGroups: groupByCoin(sorted)
        };
      })
      .sort((a, b) => b.fills[0].timestamp - a.fills[0].timestamp);
  }

  function applyFilters(items: Trade[], mode: FilterMode, coin: string): Trade[] {
    const normalizedCoin = coin.trim().toLowerCase();
    return items.filter(fill => {
      if (normalizedCoin && !fill.coin.toLowerCase().includes(normalizedCoin)) return false;
      if (mode === 'opens') return fill.direction?.toLowerCase().includes('open');
      if (mode === 'closes') return fill.direction?.toLowerCase().includes('close');
      if (mode === 'profitable') return (fill.closedPnl ?? 0) > 0;
      if (mode === 'large') return fill.size * fill.price >= 10_000;
      return true;
    });
  }

</script>

<div class="fills-list">
  {#if incomplete}
    <div class="warning-banner">
      Some fills may be missing - Hyperliquid returned an error for part of the range
    </div>
  {/if}

  {#if error && fills.length === 0 && !loading}
    <Empty.Root class="py-12">
      <Empty.Header>
        <Empty.Media variant="icon" class="bg-loss/10 text-loss"><CloudAlertIcon /></Empty.Media>
        <Empty.Title>Could not load fills</Empty.Title>
        <Empty.Description>{error}</Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {:else if fills.length === 0 && !loading}
    <Empty.Root class="py-12">
      <Empty.Header>
        <Empty.Media variant="icon"><ReceiptIcon /></Empty.Media>
        <Empty.Title>No fills yet</Empty.Title>
        <Empty.Description>Nothing in the loaded range for this wallet.</Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {:else}
    <div class="filters">
      <ToggleGroup.Root
        type="single"
        aria-label="Fill filters"
        class="relative h-10 w-full rounded-[var(--radius-md)] border border-border-subtle bg-card p-1"
        bind:value={() => filterMode, (v) => { if (v) filterMode = v as FilterMode; }}
      >
        <SegmentedIndicator index={filterIndex} count={FILTERS.length} />
        {#each FILTERS as f (f.value)}
          <ToggleGroup.Item
            value={f.value}
            class="relative z-10 h-full min-w-0 flex-1 rounded-[calc(var(--radius-md)-2px)] px-1 text-xs font-semibold text-subtle transition-colors duration-150 hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:text-foreground aria-pressed:bg-transparent"
          >
            {f.label}
          </ToggleGroup.Item>
        {/each}
      </ToggleGroup.Root>

      <InputGroup.Root class="h-10 rounded-[var(--radius-md)] border-border-subtle bg-card dark:bg-card">
        <InputGroup.Addon><SearchIcon class="size-3.5" /></InputGroup.Addon>
        <InputGroup.Input
          bind:value={coinFilterInput}
          placeholder="Coin"
          autocomplete="off"
          spellcheck="false"
          aria-label="Filter by coin"
          class="uppercase placeholder:normal-case"
        />
        {#if coinFilterInput}
          <InputGroup.Addon align="inline-end">
            <InputGroup.Button size="icon-xs" aria-label="Clear coin filter" onclick={() => (coinFilterInput = '')}>
              <XIcon />
            </InputGroup.Button>
          </InputGroup.Addon>
        {/if}
      </InputGroup.Root>
    </div>

    {#if filteredFills.length === 0}
      <p class="empty compact-empty">No fills match the current filters</p>
    {/if}

    {#each visibleSections as section (section.dateKey)}
      <div class="day-section">
        <div class="day-header">
          <span class="day-label">{section.label}</span>
        </div>
        <div class="day-fills">
          {#each section.coinGroups as group, i (group.coin + '-' + group.direction + '-' + i)}
            <FillGroup
              coin={group.coin}
              fills={group.fills}
              defaultExpanded={false}
            />
          {/each}
        </div>
      </div>
    {/each}

    {#if hiddenDayCount > 0}
      <div class="load-more">
        <Button variant="outline" class="w-full text-muted-foreground" onclick={() => visibleDays += DAYS_INCREMENT}>
          Show earlier days <span class="text-subtle tabular-nums">· {hiddenDayCount} more</span>
        </Button>
      </div>
    {:else if backfilling}
      <div class="loading-history">
        <LoaderIcon class="size-3.5 animate-spin" />
        <span>Loading older history…</span>
      </div>
    {:else if hasMore}
      <div class="load-more">
        <Button variant="outline" class="w-full text-muted-foreground" onclick={() => onLoadMore?.()} disabled={loadingMore}>
          {#if loadingMore}
            <LoaderIcon class="animate-spin" /> Loading…
          {:else}
            Load older fills
          {/if}
        </Button>
      </div>
    {:else if fills.length > 0}
      <p class="history-end">All available history loaded</p>
    {/if}
  {/if}
</div>

<style>
  .fills-list {
    display: flex;
    flex-direction: column;
  }

  .filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 104px;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }







  .warning-banner {
    background: rgba(245, 158, 11, 0.1);
    border: 1px solid rgba(245, 158, 11, 0.3);
    color: var(--amber);
    font-size: 0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-md);
    margin-bottom: 0.75rem;
    text-align: center;
  }

  .day-section {
    margin-bottom: 0.5rem;
  }

  .day-header {
    display: flex;
    align-items: center;
    padding: 0.75rem 0.25rem 0.5rem;
    position: sticky;
    top: var(--header-h);
    z-index: 5;
    background: var(--bg-primary);
  }

  .day-label {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text-primary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .day-fills {
    display: flex;
    flex-direction: column;
  }

  .empty {
    color: var(--text-secondary);
    text-align: center;
    padding: 3rem 1rem;
    margin: 0;
    font-size: 0.875rem;
  }

  .compact-empty {
    padding: 1.25rem 1rem;
  }




  .load-more {
    padding: 1rem 0 0.5rem;
    display: flex;
    justify-content: center;
  }




  .loading-history {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 1rem;
    color: var(--text-tertiary);
    font-size: 0.75rem;
  }


  .history-end {
    color: var(--text-tertiary);
    text-align: center;
    padding: 1rem;
    margin: 0;
    font-size: 0.75rem;
  }


  :global(.compact) .filters {
    grid-template-columns: 1fr;
  }

  :global(.compact) .day-header {
    padding-top: 0.5rem;
  }

  @media (max-width: 380px) {
    .filters {
      grid-template-columns: 1fr;
    }
  }
</style>
