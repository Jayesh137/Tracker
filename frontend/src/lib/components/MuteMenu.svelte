<script lang="ts">
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import BellIcon from '@lucide/svelte/icons/bell';
  import BellOffIcon from '@lucide/svelte/icons/bell-off';
  import { cn } from '$lib/utils';
  import { MUTE_FOREVER, isMuted, muteWallet } from '../stores/wallets';
  import { toast } from '../stores/toast';
  import type { Wallet } from '../types';

  let { wallet, now }: { wallet: Wallet; now: number } = $props();

  const HOUR = 3_600_000;
  // Short pause, overnight, a day, a week, or until switched back on
  const OPTIONS: Array<{ label: string; ms: number | null }> = [
    { label: '1 hour', ms: HOUR },
    { label: '8 hours', ms: 8 * HOUR },
    { label: '24 hours', ms: 24 * HOUR },
    { label: '1 week', ms: 7 * 24 * HOUR },
    { label: 'Until I unmute', ms: null }
  ];

  const muted = $derived(isMuted(wallet, now));
  const label = $derived(wallet.name || 'wallet');

  async function mute(ms: number | null) {
    const ok = await muteWallet(wallet.address, ms === null ? MUTE_FOREVER : Date.now() + ms);
    if (ok) toast.success(`Muted ${label}`);
    else toast.error(`Could not mute ${label}`);
  }

  async function unmute() {
    const ok = await muteWallet(wallet.address, null);
    if (ok) toast.success(`Unmuted ${label}`);
    else toast.error(`Could not unmute ${label}`);
  }
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    class={cn(
      'flex size-9 items-center justify-center rounded-md text-subtle outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
      muted && 'text-[var(--amber)] hover:text-[var(--amber)]'
    )}
    aria-label={muted ? `${label} is muted` : `Mute ${label}`}
  >
    {#if muted}<BellOffIcon class="size-4" />{:else}<BellIcon class="size-4" />{/if}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" sideOffset={6} class="min-w-[180px] rounded-[var(--radius-lg)] p-1.5">
    <DropdownMenu.Label class="px-2 pt-1 pb-1.5 text-[0.6875rem] font-semibold tracking-wider text-subtle uppercase">
      {muted ? 'Change mute' : 'Mute alerts for'}
    </DropdownMenu.Label>
    {#each OPTIONS as option (option.label)}
      <DropdownMenu.Item class="rounded-[var(--radius-md)] px-2 py-2" onSelect={() => mute(option.ms)}>
        {option.label}
      </DropdownMenu.Item>
    {/each}
    {#if muted}
      <DropdownMenu.Separator class="my-1.5" />
      <DropdownMenu.Item class="gap-2.5 rounded-[var(--radius-md)] px-2 py-2 font-medium" onSelect={unmute}>
        <BellIcon class="size-4" /> Unmute
      </DropdownMenu.Item>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
