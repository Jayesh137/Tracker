<script lang="ts">
  import { untrack } from 'svelte';
  import { Tween, prefersReducedMotion } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';

  // Rolls to a new value when it actually changes (live account value).
  // First render and wallet switches snap; reduced-motion always snaps.
  let {
    value,
    format,
    resetKey = ''
  }: { value: number; format: (n: number) => string; resetKey?: string } = $props();

  const tween = new Tween(untrack(() => value), { duration: 300, easing: cubicOut });
  let lastKey = untrack(() => resetKey);

  $effect(() => {
    const snap = prefersReducedMotion.current || resetKey !== lastKey;
    lastKey = resetKey;
    tween.set(value, snap ? { duration: 0 } : undefined);
  });
</script>

<span class="tabular-nums">{format(tween.current)}</span>
