<script lang="ts">
  import WalletDropdown from './WalletDropdown.svelte';
  import { Button } from '$lib/components/ui/button';
  import SettingsIcon from '@lucide/svelte/icons/settings-2';
  import LoaderIcon from '@lucide/svelte/icons/loader-circle';
  import { isLoading } from '../stores/wallets';

  let {
    onAddWallet = () => {},
    onOpenSettings = () => {}
  }: { onAddWallet?: () => void; onOpenSettings?: () => void } = $props();
</script>

<header
  class="sticky top-0 z-40 flex h-(--header-h) items-center justify-between gap-3 border-b border-border-subtle bg-background/80 px-4 pt-(--safe-top) backdrop-blur-xl backdrop-saturate-150"
>
  <div class="flex items-center gap-2">
    <img src="/icons/hyperliquid-logo.png" alt="Hyperliquid" class="h-7 w-auto" />
    {#if $isLoading}
      <LoaderIcon class="size-3.5 animate-spin text-subtle" aria-label="Loading" />
    {/if}
  </div>

  <WalletDropdown {onAddWallet} />

  <Button
    variant="ghost"
    size="icon"
    class="text-muted-foreground hover:text-foreground"
    onclick={onOpenSettings}
    aria-label="Settings"
  >
    <SettingsIcon class="size-5" />
  </Button>
</header>
