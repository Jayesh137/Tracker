<script lang="ts">
  import * as Tabs from '$lib/components/ui/tabs';
  import { SegmentedIndicator } from '$lib/components/ui/segmented';
  import LayersIcon from '@lucide/svelte/icons/layers';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';

  type Tab = 'positions' | 'fills';

  let { activeTab = $bindable<Tab>('positions') }: { activeTab?: Tab } = $props();

  const tabs = [
    { value: 'positions', label: 'Positions', icon: LayersIcon },
    { value: 'fills', label: 'Fills', icon: ChartColumnIcon }
  ] as const;

  let activeIndex = $derived(tabs.findIndex((t) => t.value === activeTab));
</script>

<div class="px-4 pt-3 pb-1">
  <Tabs.Root bind:value={activeTab as string}>
    <Tabs.List class="relative h-11 w-full rounded-[var(--radius-md)] border border-border-subtle bg-card p-1">
      <SegmentedIndicator index={activeIndex} count={tabs.length} />
      {#each tabs as tab (tab.value)}
        {@const Icon = tab.icon}
        <Tabs.Trigger
          value={tab.value}
          class="group z-10 h-full gap-2 rounded-[calc(var(--radius-md)-2px)] border-0 text-[0.875rem] text-subtle transition-colors duration-150 data-active:bg-transparent data-active:text-foreground data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent"
        >
          <Icon class="size-4 opacity-70 transition-[color,opacity] duration-150 group-data-active:text-brand group-data-active:opacity-100" />
          {tab.label}
        </Tabs.Trigger>
      {/each}
    </Tabs.List>
  </Tabs.Root>
</div>
