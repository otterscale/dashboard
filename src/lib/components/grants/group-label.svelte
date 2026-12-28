<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import type { GroupRef } from '$lib/grants';
	import { m } from '$lib/messages';

	let { group }: { group: GroupRef } = $props();
</script>

<div class="flex min-w-0 flex-col items-start gap-0.5">
	<span class="flex flex-wrap items-center gap-2">
		<span class="font-medium wrap-anywhere">{group.name}</span>
		{#if group.hasSubgroups}
			<Badge variant="secondary">{m.grants_group_with_subgroups()}</Badge>
		{/if}
		{#if group.missing}
			<Badge variant="destructive">
				{group.missing.daysLeft === undefined
					? m.grants_group_missing()
					: m.grants_group_missing_removal({ days: group.missing.daysLeft })}
			</Badge>
		{/if}
	</span>
	{#if group.ou}
		<span class="text-xs wrap-anywhere text-muted-foreground">{group.ou}</span>
	{/if}
</div>
