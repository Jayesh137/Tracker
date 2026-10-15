<script lang="ts">
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';
  import Header from './lib/components/Header.svelte';
  import TabBar from './lib/components/TabBar.svelte';
  import PositionCard from './lib/components/PositionCard.svelte';
  import PositionCardSkeleton from './lib/components/PositionCardSkeleton.svelte';
  import FillsList from './lib/components/FillsList.svelte';
  import PositionChanges from './lib/components/PositionChanges.svelte';
  import type AddWalletType from './lib/components/AddWallet.svelte';
  import type SettingsDrawerType from './lib/components/SettingsDrawer.svelte';
  import AccountBalance from './lib/components/AccountBalance.svelte';
  import Toast from './lib/components/Toast.svelte';
  import * as InputGroup from '$lib/components/ui/input-group';
  import * as Empty from '$lib/components/ui/empty';
  import { Button } from '$lib/components/ui/button';
  import SearchIcon from '@lucide/svelte/icons/search';
  import XIcon from '@lucide/svelte/icons/x';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import LayersIcon from '@lucide/svelte/icons/layers';
  import SearchXIcon from '@lucide/svelte/icons/search-x';
  import CloudAlertIcon from '@lucide/svelte/icons/cloud-alert';
  import RadarIcon from '@lucide/svelte/icons/radar';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import LoaderIcon from '@lucide/svelte/icons/loader-circle';
  import {
    selectedWallet,
    loadWallets,
    openWallet,
    hasWallets
  } from './lib/stores/wallets';
  import {
    positions,
    positionsLoading,
    positionsError,
    loadPositions,
    accountSummary,
    positionChanges
  } from './lib/stores/positions';
  import {
    trades,
    tradesLoading,
    tradesBackfilling,
    tradesLoadingMore,
    loadTrades,
    loadMoreTrades,
    resetTradesState,
    tradesHasMore,
    tradesError
  } from './lib/stores/trades';
  import { connectStream, disconnectStream } from './lib/stores/liveStream';
  import { compactMode } from './lib/stores/preferences';

  let activeTab: 'positions' | 'fills' = 'positions';
  let showAddWallet = false;
  let showSettings = false;
  let refreshInterval: ReturnType<typeof setInterval>;
  let positionSearch = '';
  let isRefreshing = false;
  let loadedWalletAddress: string | null = null;

  // Sheets pull in vaul + dialog code; load them on first open, not at startup
  let AddWallet: typeof AddWalletType | null = null;
  let SettingsDrawer: typeof SettingsDrawerType | null = null;
  $: if (showAddWallet && !AddWallet) {
    import('./lib/components/AddWallet.svelte').then(m => AddWallet = m.default);
  }
  $: if (showSettings && !SettingsDrawer) {
    import('./lib/components/SettingsDrawer.svelte').then(m => SettingsDrawer = m.default);
  }

  $: filteredPositions = $positions
    .filter(p => p.coin.toLowerCase().includes(positionSearch.toLowerCase()))
    .sort((a, b) => (b.size * b.currentPrice) - (a.size * a.currentPrice));

  onMount(() => {
    // Opened from a trade alert (app wasn't running): /?wallet=0x…
    const linkedWallet = new URLSearchParams(location.search).get('wallet');
    if (linkedWallet) {
      openWallet(linkedWallet);
      history.replaceState(null, '', location.pathname);
    }
    loadWallets();

    // Alert tapped while the app was already open
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'open-wallet' && typeof event.data.address === 'string') {
        openWallet(event.data.address);
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);

    refreshInterval = setInterval(() => {
      if ($selectedWallet) loadPositions($selectedWallet.address);
    }, 15000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && $selectedWallet) {
        loadPositions($selectedWallet.address);
        loadTrades($selectedWallet.address);
        connectStream($selectedWallet.address);
      } else if (document.visibilityState === 'hidden') {
        disconnectStream();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(refreshInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
      disconnectStream();
    };
  });

  $: if ($selectedWallet && $selectedWallet.address !== loadedWalletAddress) {
    loadedWalletAddress = $selectedWallet.address;
    resetTradesState();
    loadPositions($selectedWallet.address);
    loadTrades($selectedWallet.address);
    connectStream($selectedWallet.address);
  }

  async function handleRefresh() {
    if (isRefreshing || !$selectedWallet) return;
    isRefreshing = true;
    await Promise.all([
      loadPositions($selectedWallet.address),
      loadTrades($selectedWallet.address)
    ]);
    isRefreshing = false;
  }

  // ── Pull-to-refresh ──────────────────────────────────────────────────────────
  let isPulling = false;
  let pullDistance = 0;
  const PULL_THRESHOLD = 64;

  // The document scrolls, not .content — its own scrollTop is always 0, so
  // checking it made every upward scroll look like a pull and blocked it.
  function atPageTop(): boolean {
    return (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;
  }

  function pullToRefresh(node: HTMLElement) {
    let startY = 0;

    function onTouchStart(e: TouchEvent) {
      startY = atPageTop() ? e.touches[0].clientY : 0;
    }

    function onTouchMove(e: TouchEvent) {
      if (!startY) return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 0 && atPageTop()) {
        e.preventDefault();
        isPulling = true;
        pullDistance = Math.min(dy * 0.52, PULL_THRESHOLD * 1.25);
      } else if (dy < 0 || !atPageTop()) {
        startY = 0;
        isPulling = false;
        pullDistance = 0;
      }
    }

    function onTouchEnd() {
      if (isPulling && pullDistance >= PULL_THRESHOLD) handleRefresh();
      isPulling = false;
      pullDistance = 0;
      startY = 0;
    }

    node.addEventListener('touchstart', onTouchStart, { passive: true });
    node.addEventListener('touchmove', onTouchMove, { passive: false });
    node.addEventListener('touchend', onTouchEnd, { passive: true });

    return {
      destroy() {
        node.removeEventListener('touchstart', onTouchStart);
        node.removeEventListener('touchmove', onTouchMove);
        node.removeEventListener('touchend', onTouchEnd);
      }
    };
  }
</script>

<Toast />

<div class="app" class:compact={$compactMode} data-vaul-drawer-wrapper>
  <Header
    onAddWallet={() => showAddWallet = true}
    onOpenSettings={() => showSettings = true}
  />

  {#if !$hasWallets}
    <div class="flex flex-1 items-center" in:fade={{ duration: 200 }}>
      <Empty.Root class="border-0">
        <Empty.Header class="max-w-[280px]">
          <Empty.Media class="mb-4 flex size-16 items-center justify-center rounded-2xl border border-border-subtle bg-card text-brand shadow-[0_0_40px_-8px_var(--brand-glow)]">
            <RadarIcon class="size-7" strokeWidth={1.5} />
          </Empty.Media>
          <Empty.Title class="text-xl font-semibold tracking-tight">Start tracking</Empty.Title>
          <Empty.Description>Add a Hyperliquid wallet to follow its positions and fills in real time.</Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <Button size="lg" onclick={() => showAddWallet = true}>
            <PlusIcon /> Add wallet
          </Button>
        </Empty.Content>
      </Empty.Root>
    </div>

  {:else}
    <TabBar bind:activeTab />

    {#if activeTab === 'positions'}
      <AccountBalance account={$accountSummary} />
    {/if}

    <!-- Pull-to-refresh indicator -->
    {#if isPulling || isRefreshing}
      <div
        class="ptr-indicator"
        class:ready={pullDistance >= PULL_THRESHOLD}
        style:height="{isRefreshing ? '48px' : Math.max(0, pullDistance) + 'px'}"
      >
        <div class="ptr-icon">
          {#if isRefreshing}
            <LoaderIcon class="size-4 animate-spin" />
          {:else}
            <ArrowDownIcon class="ptr-arrow size-4" />
          {/if}
        </div>
      </div>
    {/if}

    <div class="content" use:pullToRefresh>
      {#if activeTab === 'positions'}
        <PositionChanges changes={$positionChanges} />

        {#if $positions.length > 0 || positionSearch}
          <InputGroup.Root class="mb-3 h-11 rounded-[var(--radius-md)] border-border-subtle bg-card dark:bg-card">
            <InputGroup.Addon class="pl-3"><SearchIcon /></InputGroup.Addon>
            <InputGroup.Input
              bind:value={positionSearch}
              placeholder="Search positions"
              aria-label="Search positions"
              autocomplete="off"
              spellcheck="false"
            />
            {#if positionSearch}
              <InputGroup.Addon align="inline-end">
                <InputGroup.Button size="icon-xs" aria-label="Clear search" onclick={() => positionSearch = ''}>
                  <XIcon />
                </InputGroup.Button>
              </InputGroup.Addon>
            {/if}
          </InputGroup.Root>
        {/if}

        {#if $positionsLoading && $positions.length === 0}
          <PositionCardSkeleton count={3} />
        {:else if $positionsError && $positions.length === 0}
          <Empty.Root class="py-12">
            <Empty.Header>
              <Empty.Media variant="icon" class="bg-loss/10 text-loss"><CloudAlertIcon /></Empty.Media>
              <Empty.Title>Could not load positions</Empty.Title>
              <Empty.Description>Check your connection and try again.</Empty.Description>
            </Empty.Header>
            <Empty.Content>
              <Button variant="outline" onclick={() => $selectedWallet && loadPositions($selectedWallet.address)}>Retry</Button>
            </Empty.Content>
          </Empty.Root>
        {:else if $positions.length === 0}
          <Empty.Root class="py-12">
            <Empty.Header>
              <Empty.Media variant="icon"><LayersIcon /></Empty.Media>
              <Empty.Title>No open positions</Empty.Title>
              <Empty.Description>New positions appear here as soon as they open.</Empty.Description>
            </Empty.Header>
          </Empty.Root>
        {:else if filteredPositions.length === 0}
          <Empty.Root class="py-12">
            <Empty.Header>
              <Empty.Media variant="icon"><SearchXIcon /></Empty.Media>
              <Empty.Title>No matches</Empty.Title>
              <Empty.Description>No positions match "{positionSearch}".</Empty.Description>
            </Empty.Header>
          </Empty.Root>
        {:else}
          <div class="positions-grid">
            {#each filteredPositions as position, i (position.coin)}
              <div style="animation-delay: {Math.min(i, 6) * 40}ms" class="position-item">
                <PositionCard {position} accountValue={$accountSummary?.accountValue ?? null} />
              </div>
            {/each}
          </div>
        {/if}

      {:else}
        <FillsList
          fills={$trades}
          loading={$tradesLoading}
          backfilling={$tradesBackfilling}
          loadingMore={$tradesLoadingMore}
          hasMore={$tradesHasMore}
          error={$tradesError}
          onLoadMore={loadMoreTrades}
        />
      {/if}
    </div>
  {/if}
</div>

{#if SettingsDrawer}
  <svelte:component this={SettingsDrawer} bind:open={showSettings} onAddWallet={() => showAddWallet = true} />
{/if}
{#if AddWallet}
  <svelte:component this={AddWallet} bind:open={showAddWallet} />
{/if}

<style>
  .app {
    min-height: 100vh;
    min-height: 100dvh;
    background: var(--bg-primary);
    display: flex;
    flex-direction: column;
    position: relative;
  }

  .content {
    flex: 1;
    padding: 0.75rem 1rem 1rem;
    padding-bottom: calc(1rem + var(--safe-bottom, 0px));
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }

  /* ── Pull-to-refresh ── */
  .ptr-indicator {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 8px;
    overflow: hidden;
    transition: height var(--transition-base);
    flex-shrink: 0;
  }

  .ptr-icon {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: var(--bg-card);
    border: 1px solid var(--border);
    color: var(--text-tertiary);
    transition: border-color var(--transition-fast), color var(--transition-fast);
    flex-shrink: 0;
  }

  .ptr-indicator.ready .ptr-icon {
    border-color: var(--text-secondary);
    color: var(--text-primary);
  }

  .ptr-icon :global(.ptr-arrow) {
    transition: transform var(--transition-base);
  }

  .ptr-indicator.ready .ptr-icon :global(.ptr-arrow) {
    transform: rotate(180deg);
  }

  /* ── Positions grid ── */
  .positions-grid {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .position-item {
    animation: slideUp 250ms var(--ease-out) backwards;
  }

  @keyframes slideUp {
    from { opacity: 0; transform: translateY(8px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .compact .content {
    padding: 0.5rem 0.75rem 0.75rem;
  }

  .compact .positions-grid {
    gap: 0.5rem;
  }
</style>
