<script lang="ts">
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleHelpIcon from '@lucide/svelte/icons/circle-question-mark';
	import LinkIcon from '@lucide/svelte/icons/link';

	import * as Item from '$lib/components/ui/item';
	import { type ClusterUse, type GrantUse, USE_FORBIDDEN } from '$lib/grants';
	import { m } from '$lib/messages';

	let { uses }: { uses: ClusterUse[] } = $props();

	const kinds: Record<GrantUse['kind'], (inputs: { name: string }) => string> = {
		workspace: m.grants_use_workspace,
		'cluster-admin': m.grants_use_cluster_admin,
		'cluster-binding': m.grants_use_cluster_binding,
		binding: m.grants_use_binding
	};
	const explain = (reason: string) =>
		reason === USE_FORBIDDEN ? m.grants_use_forbidden() : reason;
</script>

<ul class="flex max-h-72 flex-col gap-2 overflow-y-auto" data-testid="cluster-uses">
	{#each uses as use (use.cluster)}
		<li>
			<Item.Root variant="outline" size="sm">
				<Item.Media variant="icon">
					{#if use.state === 'used'}
						<LinkIcon />
					{:else if use.state === 'unknown'}
						<CircleHelpIcon class="text-destructive" />
					{:else}
						<CircleCheckIcon class="text-muted-foreground" />
					{/if}
				</Item.Media>
				<Item.Content class="min-w-0">
					<Item.Title class="wrap-anywhere">{use.cluster}</Item.Title>
					<div class="text-sm wrap-anywhere text-muted-foreground">
						{#if use.state === 'used'}
							{#each use.by as { kind, name } (`${kind}:${name}`)}
								<p>{kinds[kind]({ name })}</p>
							{/each}
							{#if use.unchecked !== undefined}
								<p class="text-destructive">
									{m.grants_use_rest_unknown({ reason: explain(use.unchecked) })}
								</p>
							{/if}
						{:else if use.state === 'unknown'}
							{m.grants_use_unknown({ reason: explain(use.reason) })}
						{:else}
							{m.grants_use_none()}
						{/if}
					</div>
				</Item.Content>
			</Item.Root>
		</li>
	{:else}
		<li class="text-sm text-muted-foreground">{m.grants_no_clusters()}</li>
	{/each}
</ul>
