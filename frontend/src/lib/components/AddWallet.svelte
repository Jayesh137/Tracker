<script lang="ts">
  import * as Drawer from '$lib/components/ui/drawer';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Label } from '$lib/components/ui/label';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import LoaderIcon from '@lucide/svelte/icons/loader-circle';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { cn } from '$lib/utils';
  import { addWallet, wallets, error } from '../stores/wallets';

  const MAX_WALLETS = 10;

  let { open = $bindable(false) }: { open?: boolean } = $props();

  let name = $state('');
  let address = $state('');
  let isAdding = $state(false);
  let showSuccess = $state(false);
  let shake = $state(false);

  let cleanAddress = $derived(address.trim());
  let addressValid = $derived(/^0x[a-fA-F0-9]{40}$/.test(cleanAddress));
  let showAddressError = $derived(cleanAddress.length > 0 && !addressValid);
  let walletCount = $derived($wallets.length);
  let canAdd = $derived(walletCount < MAX_WALLETS);

  // Fresh form each time the sheet opens
  $effect(() => {
    if (open) {
      name = '';
      address = '';
      showSuccess = false;
    }
  });

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!addressValid) return;

    isAdding = true;
    const finalName = name.trim() || `${cleanAddress.slice(0, 6)}…${cleanAddress.slice(-4)}`;
    const success = await addWallet(cleanAddress, finalName);
    isAdding = false;

    if (success) {
      showSuccess = true;
      setTimeout(() => (open = false), 700);
    } else {
      shake = true;
      setTimeout(() => (shake = false), 400);
    }
  }
</script>

<Drawer.Root bind:open repositionInputs={false}>
  <Drawer.Content>
    <div class={cn('mx-auto flex w-full max-w-md flex-col px-5 pt-2 pb-6', shake && 'animate-[shake_0.4s_ease-out]')}>
      <Drawer.Header class="px-0 pb-5 text-left">
        <Drawer.Title class="text-lg font-semibold tracking-tight">Add wallet</Drawer.Title>
        <Drawer.Description>Track positions and fills for any Hyperliquid address.</Drawer.Description>
      </Drawer.Header>

      {#if showSuccess}
        <div class="flex flex-col items-center gap-3 py-8 text-profit">
          <CircleCheckIcon class="size-12 animate-in zoom-in-90 fade-in duration-200" strokeWidth={1.5} />
          <p class="font-medium">Wallet added</p>
        </div>
      {:else if !canAdd}
        <div class="flex flex-col items-center gap-2 py-8 text-center">
          <CircleAlertIcon class="size-10 text-subtle" strokeWidth={1.5} />
          <p class="font-medium">Maximum {MAX_WALLETS} wallets reached</p>
          <p class="text-sm text-subtle">Remove a wallet to add a new one.</p>
        </div>
      {:else}
        <form class="flex flex-col gap-5" onsubmit={handleSubmit}>
          <div class="flex flex-col gap-2">
            <Label for="wallet-address">Address</Label>
            <Input
              id="wallet-address"
              bind:value={address}
              placeholder="0x…"
              disabled={isAdding}
              autocomplete="off"
              spellcheck="false"
              aria-invalid={showAddressError}
              class="h-11 bg-background font-mono dark:bg-background"
            />
            {#if showAddressError}
              <p class="text-xs text-loss">Must be a 0x address (40 hex characters)</p>
            {/if}
          </div>

          <div class="flex flex-col gap-2">
            <Label for="wallet-name">
              Name <span class="font-normal text-subtle">(optional)</span>
            </Label>
            <Input
              id="wallet-name"
              bind:value={name}
              placeholder="Defaults to the shortened address"
              disabled={isAdding}
              autocomplete="off"
              class="h-11 bg-background dark:bg-background"
            />
          </div>

          {#if $error}
            <div class="flex items-center gap-2 rounded-[var(--radius-md)] border border-loss/30 bg-loss/10 px-3 py-2.5 text-sm text-loss">
              <CircleAlertIcon class="size-4 shrink-0" />
              {$error}
            </div>
          {/if}

          <Button type="submit" size="lg" class="mt-1 w-full" disabled={isAdding || !addressValid}>
            {#if isAdding}
              <LoaderIcon class="animate-spin" /> Adding…
            {:else}
              <PlusIcon /> Add wallet
            {/if}
          </Button>

          <div class="flex items-center gap-3">
            <div class="h-1 flex-1 overflow-hidden rounded-full bg-border">
              <div
                class="h-full rounded-full bg-brand transition-[width] duration-200 ease-out"
                style:width="{(walletCount / MAX_WALLETS) * 100}%"
              ></div>
            </div>
            <span class="text-xs text-subtle tabular-nums">{walletCount} of {MAX_WALLETS}</span>
          </div>
        </form>
      {/if}
    </div>
  </Drawer.Content>
</Drawer.Root>

<style>
  @keyframes -global-shake {
    0%, 100% { transform: translateX(0); }
    20%, 60% { transform: translateX(-4px); }
    40%, 80% { transform: translateX(4px); }
  }
</style>
