<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { daysUntilRemoval, type GroupRef } from '$lib/grants';
	import { m } from '$lib/messages';

	let { group }: { group: GroupRef } = $props();
</script>

<div class="flex min-w-0 flex-col items-start gap-0.5">
	<span class="flex flex-wrap items-center gap-2">
		<span class="font-medium wrap-anywhere">{group.name}</span>
		{#if group.missingSince}
			<Badge variant="destructive">
				{m.grants_group_missing({ days: daysUntilRemoval(group.missingSince, new Date()) })}
			</Badge>
		{/if}
	</span>
	{#if group.ou}
		<span class="text-xs wrap-anywhere text-muted-foreground">{group.ou}</span>
	{/if}
</div>
