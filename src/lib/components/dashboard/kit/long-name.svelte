<script lang="ts">
	import { splitTail } from '$lib/components/dashboard/model/analytics/lib/pods';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import { cn } from '$lib/utils';

	// A node, Pod or claim name on one line: cut in the middle, so the suffix that tells two
	// names apart stays, with the whole name in a tooltip. The parent sets how wide it may be.
	let { name, class: className }: { name: string; class?: string } = $props();

	const parts = $derived(splitTail(name));
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			<span {...props} class={cn('flex min-w-0', className)} aria-label={name}>
				<span class="truncate">{parts[0]}</span><span class="shrink-0">{parts[1]}</span>
			</span>
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content side="top" align="start" class="max-w-none">
		<p class="font-mono text-xs whitespace-nowrap">{name}</p>
	</Tooltip.Content>
</Tooltip.Root>
