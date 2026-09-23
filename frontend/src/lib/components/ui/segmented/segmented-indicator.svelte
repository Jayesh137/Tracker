<script lang="ts">
	import { cn } from "$lib/utils.js";

	// Pill that glides behind the active item of an equal-width segmented control.
	// Parent needs `relative p-1`, items need `relative z-10 flex-1`.
	let {
		index,
		count,
		class: className,
	}: { index: number; count: number; class?: string } = $props();
</script>

<span
	aria-hidden="true"
	class={cn(
		"pointer-events-none absolute inset-y-1 left-1 rounded-[calc(var(--radius-md)-2px)] bg-elevated",
		"shadow-[0_1px_3px_rgba(0,0,0,0.5),inset_0_0_0_1px_rgba(255,255,255,0.06)]",
		"transition-[transform,opacity] duration-200 ease-out",
		className
	)}
	style:width="calc((100% - 0.5rem) / {count})"
	style:transform="translateX({Math.max(index, 0) * 100}%)"
	style:opacity={index < 0 ? 0 : 1}
></span>
