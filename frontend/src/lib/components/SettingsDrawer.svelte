<script lang="ts">
  import * as Drawer from '$lib/components/ui/drawer';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import { Button } from '$lib/components/ui/button';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import TrashIcon from '@lucide/svelte/icons/trash-2';
  import WalletIcon from '@lucide/svelte/icons/wallet';
  import NotificationSettings from './NotificationSettings.svelte';
  import MuteMenu from './MuteMenu.svelte';
  import { wallets, removeWallet, muteStatus } from '../stores/wallets';
  import { toast } from '../stores/toast';
  import type { Wallet } from '../types';

  let {
    open = $bindable(false),
    onAddWallet = () => {}
  }: { open?: boolean; onAddWallet?: () => void } = $props();

  // Keeps the "time left" on muted wallets current while the drawer is open
  let now = $state(Date.now());
  $effect(() => {
    if (!open) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  let pendingRemoval = $state<Wallet | null>(null);
  let confirmOpen = $state(false);

  function askRemove(wallet: Wallet) {
    pendingRemoval = wallet;
    confirmOpen = true;
  }

  async function confirmRemove() {
    const wallet = pendingRemoval;
    confirmOpen = false;
    if (!wallet) return;
    const ok = await removeWallet(wallet.address);
    if (ok) toast.success(`Removed ${wallet.name}`);
    else toast.error(`Could not remove ${wallet.name}`);
  }

  function shorten(addr: string): string {
    return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  }
</script>

<Drawer.Root bind:open>
  <Drawer.Content>
    <div class="mx-auto flex w-full max-w-md flex-col overflow-y-auto px-5 pt-2 pb-6">
      <Drawer.Header class="px-0 pb-5 text-left">
        <Drawer.Title class="text-lg font-semibold tracking-tight">Settings</Drawer.Title>
        <Drawer.Description class="sr-only">Alerts, display and tracked wallets</Drawer.Description>
      </Drawer.Header>

      <NotificationSettings />

      <section class="mt-6 flex flex-col gap-2">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-[0.6875rem] font-semibold tracking-wider text-subtle uppercase">Tracked wallets</h3>
          <Button
            variant="ghost"
            size="sm"
            class="-mr-2 h-8 text-brand hover:text-brand"
            onclick={() => { open = false; onAddWallet(); }}
          >
            <PlusIcon /> Add
          </Button>
        </div>

        {#if $wallets.length === 0}
          <div class="flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-border py-8 text-subtle">
            <WalletIcon class="size-6 opacity-60" strokeWidth={1.5} />
            <p class="text-sm">No wallets tracked yet</p>
          </div>
        {:else}
          <ul class="divide-y divide-border-subtle overflow-hidden rounded-[var(--radius-lg)] border border-border-subtle bg-card">
            {#each $wallets as wallet (wallet.address)}
              {@const status = muteStatus(wallet, now)}
              <li class="flex items-center gap-3 py-2.5 pr-2 pl-4">
                <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/15 text-sm font-semibold text-brand">
                  {wallet.name.charAt(0).toUpperCase()}
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-[0.9375rem] font-medium">{wallet.name}</span>
                  {#if status}
                    <span class="text-[0.6875rem] font-medium text-[var(--amber)]">{status}</span>
                  {:else}
                    <span class="font-mono text-[0.6875rem] text-subtle">{shorten(wallet.address)}</span>
                  {/if}
                </span>
                <MuteMenu {wallet} {now} />
                <Button
                  variant="ghost"
                  size="icon"
                  class="text-subtle hover:bg-loss/10 hover:text-loss"
                  onclick={() => askRemove(wallet)}
                  aria-label="Remove {wallet.name}"
                >
                  <TrashIcon />
                </Button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    </div>
  </Drawer.Content>
</Drawer.Root>

<AlertDialog.Root bind:open={confirmOpen}>
  <AlertDialog.Content size="sm">
    <AlertDialog.Header>
      <AlertDialog.Title>Remove {pendingRemoval?.name}?</AlertDialog.Title>
      <AlertDialog.Description>
        It will no longer be tracked. You can add it again at any time.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <AlertDialog.Action class="bg-loss text-white hover:bg-loss/90" onclick={confirmRemove}>Remove</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
