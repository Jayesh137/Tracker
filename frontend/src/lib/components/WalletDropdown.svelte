<script lang="ts">
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import CheckIcon from '@lucide/svelte/icons/check';
  import PinIcon from '@lucide/svelte/icons/pin';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import BellOffIcon from '@lucide/svelte/icons/bell-off';
  import { cn } from '$lib/utils';
  import { wallets, selectedWallet, togglePinnedWallet, isMuted } from '../stores/wallets';
  import { pinnedWalletSet } from '../stores/preferences';
  import { copyToClipboard } from '../utils/clipboard';
  import type { Wallet } from '../types';

  let { onAddWallet = () => {} }: { onAddWallet?: () => void } = $props();

  let open = $state(false);

  function selectWallet(wallet: Wallet) {
    selectedWallet.set(wallet);
  }

  function shorten(addr: string): string {
    return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  }

  // Row actions live inside a menu item; keep them from selecting the row
  function rowAction(e: Event, fn: () => void) {
    e.stopPropagation();
    e.preventDefault();
    fn();
  }
</script>

<DropdownMenu.Root bind:open>
  <DropdownMenu.Trigger
    class={cn(
      'flex h-10 min-w-0 max-w-[55vw] flex-1 items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border bg-card px-3 text-sm font-medium',
      'transition-[border-color,background-color] duration-150 ease-out hover:bg-muted data-[state=open]:border-ring outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
    )}
  >
    {#if $selectedWallet}
      <span class="flex min-w-0 items-center gap-2">
        <span class="flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-brand/15 text-[0.6875rem] font-semibold text-brand">
          {$selectedWallet.name.charAt(0).toUpperCase()}
        </span>
        <span class="truncate">{$selectedWallet.name}</span>
      </span>
    {:else}
      <span class="text-subtle">Select wallet</span>
    {/if}
    <ChevronsUpDownIcon class="size-3.5 shrink-0 text-subtle" />
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="center" sideOffset={8} class="w-auto min-w-[250px] rounded-[var(--radius-lg)] p-1.5">
    {#if $wallets.length > 0}
      <DropdownMenu.Label class="px-2 pt-1 pb-1.5 text-[0.6875rem] font-semibold tracking-wider text-subtle uppercase">
        Wallets
      </DropdownMenu.Label>
    {/if}

    {#each $wallets as wallet (wallet.address)}
      {@const active = $selectedWallet?.address === wallet.address}
      {@const pinned = $pinnedWalletSet.has(wallet.address.toLowerCase())}
      <DropdownMenu.Item
        class="gap-2.5 rounded-[var(--radius-md)] py-2 pr-1 pl-2"
        onSelect={() => selectWallet(wallet)}
      >
        <span class="flex size-4 shrink-0 items-center justify-center text-brand">
          {#if active}<CheckIcon class="size-4" />{/if}
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="flex min-w-0 items-center gap-1.5">
            <span class={cn('truncate font-medium', active && 'text-foreground')}>{wallet.name || shorten(wallet.address)}</span>
            {#if isMuted(wallet)}
              <BellOffIcon class="size-3 shrink-0 text-[var(--amber)]" aria-label="Muted" />
            {/if}
          </span>
          <span class="font-mono text-[0.6875rem] text-subtle">{shorten(wallet.address)}</span>
        </span>
        <button
          type="button"
          class={cn(
            'pointer-events-auto flex size-8 items-center justify-center rounded-md text-subtle hover:bg-background/60 hover:text-foreground',
            pinned && 'text-brand hover:text-brand'
          )}
          onclick={(e) => rowAction(e, () => togglePinnedWallet(wallet.address))}
          onpointerup={(e) => e.stopPropagation()}
          aria-label={pinned ? 'Unpin wallet' : 'Pin wallet'}
          aria-pressed={pinned}
        >
          <PinIcon class="pointer-events-none size-3.5" fill={pinned ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          class="pointer-events-auto flex size-8 items-center justify-center rounded-md text-subtle hover:bg-background/60 hover:text-foreground"
          onclick={(e) => rowAction(e, () => copyToClipboard(wallet.address, 'Address copied'))}
          onpointerup={(e) => e.stopPropagation()}
          aria-label="Copy address"
        >
          <CopyIcon class="pointer-events-none size-3.5" />
        </button>
      </DropdownMenu.Item>
    {/each}

    {#if $wallets.length > 0}
      <DropdownMenu.Separator class="my-1.5" />
    {/if}

    <DropdownMenu.Item class="gap-2.5 rounded-[var(--radius-md)] px-2 py-2 font-medium" onSelect={onAddWallet}>
      <span class="flex size-4 items-center justify-center"><PlusIcon class="size-4" /></span>
      Add wallet
    </DropdownMenu.Item>
  </DropdownMenu.Content>
</DropdownMenu.Root>
