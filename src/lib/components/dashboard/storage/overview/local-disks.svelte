<script lang="ts">
	import type { PrometheusDriver } from 'prometheus-query';

	import { LongName, Meter, NUM, Panel, Tile } from '$lib/components/dashboard/kit';
	import { m } from '$lib/messages';
	import { cn } from '$lib/utils';

	import { DASH, fmtBytes, fmtPct, LEVEL_TEXT } from './format';
	import { LAYOUT } from './layout';
	import { localDisks, localLevel } from './local';
	import { InstantPoll } from './poll.svelte';
	import { LOCAL_QUERIES } from './queries';
	import { byLabels, labelsOf } from './vectors';

	// The aiDAPTIV drives TopoLVM carves into volumes: one volume group per node, outside Ceph.
	// Four numbers in the shape of the capacity cards, then each node's pool. A cluster without
	// these drives (or without TopoLVM's metrics) answers nothing, and the section is left out.
	let { client, isReloading = $bindable() }: { client: PrometheusDriver; isReloading: boolean } =
		$props();

	const poll = new InstantPoll(() => client, LOCAL_QUERIES);
	$effect(() => poll.run(isReloading));

	const CLAIM = ['namespace', 'persistentvolumeclaim'];
	const POOL = ['node', 'device_class'];
	const result = $derived.by(() => {
		const data = poll.data;
		const available = byLabels(data, 'available', POOL);
		const pools = [...byLabels(data, 'size', POOL)].flatMap(([key, size]) => {
			const free = available.get(key);
			// The node's name is everything before the device class.
			const node = key.slice(0, key.lastIndexOf('/'));
			return node && free !== undefined ? [{ node, size, available: free }] : [];
		});
		const nodeOf = new Map(
			labelsOf(data, 'nodes').map((l) => [CLAIM.map((label) => l[label]).join('/'), l.node])
		);
		const claims = [...byLabels(data, 'requested', CLAIM)].map(([key, requested]) => ({
			requested,
			node: nodeOf.get(key)
		}));
		return localDisks(pools, claims);
	});

	const nodesLabel = (count: number) =>
		count === 1 ? m.storage_local_nodes_one() : m.storage_local_nodes({ count: String(count) });
	const volumesLabel = (count: number) =>
		count === 1 ? m.storage_local_volumes_one() : m.storage_local_volumes({ count: String(count) });

	const TILE = 'min-h-[8.125rem]';
	const BIG = 'text-[1.75rem] leading-8 tracking-tight slashed-zero tabular-nums';
	const NOTE = 'mt-2 min-h-4 text-xs leading-4 text-muted-foreground';
	// A card without a bar keeps its room, so the notes line up across the row. Every note is
	// one line, so the cards hold one line for it.
	const NO_BAR = 'mt-3 block h-1.5';
	// Name, bar, then three numbers; the bar is dropped where the card is narrow.
	const ROW =
		'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 border-b @2xl/panel:grid-cols-[minmax(8rem,24rem)_minmax(4rem,1fr)_auto]';
	const NUMBERS = 'grid grid-flow-col auto-cols-[4.5rem] text-right @md/panel:auto-cols-[6.5rem]';
	const SWATCH = 'size-2.5 rounded-[3px]';
</script>

{#if result}
	<h2 class={cn(LAYOUT.heading, 'flex flex-wrap items-baseline gap-x-2')}>
		{m.storage_local_disks()}
		<span class="text-[0.8125rem] font-normal text-muted-foreground">
			{m.storage_local_subtitle()}
		</span>
	</h2>

	<div class={LAYOUT.capacity}>
		<Tile
			label={m.storage_local_allocated()}
			tooltip={m.storage_local_allocated_tooltip()}
			class={TILE}
		>
			{#snippet body()}
				<p class={cn(BIG, LEVEL_TEXT[localLevel(result.pct)])}>{fmtPct(result.pct)}</p>
				<Meter class="mt-3" value={result.pct} />
				<p class={NOTE}>
					{m.storage_local_allocated_note({
						used: fmtBytes(result.allocated),
						total: fmtBytes(result.size),
						nodes: nodesLabel(result.nodes.length)
					})}
				</p>
			{/snippet}
		</Tile>
	</div>

	<div class={LAYOUT.capacity}>
		<Tile label={m.storage_local_free()} tooltip={m.storage_local_free_tooltip()} class={TILE}>
			{#snippet body()}
				<p class={BIG}>{fmtBytes(result.free)}</p>
				<span class={NO_BAR} aria-hidden="true"></span>
				<p class={NOTE}>
					{m.storage_local_free_note({ size: fmtBytes(result.roomiest.free) })}
				</p>
			{/snippet}
		</Tile>
	</div>

	<div class={LAYOUT.capacity}>
		<Tile
			label={m.storage_local_requested()}
			tooltip={m.storage_local_requested_tooltip()}
			class={TILE}
		>
			{#snippet body()}
				<p class={BIG}>{fmtBytes(result.requested)}</p>
				<span class={NO_BAR} aria-hidden="true"></span>
				<p class={NOTE}>
					{m.storage_local_requested_note({
						volumes: volumesLabel(result.count),
						other: fmtBytes(result.other)
					})}
				</p>
			{/snippet}
		</Tile>
	</div>

	<div class={LAYOUT.capacity}>
		<Tile
			label={m.storage_local_fullest()}
			tooltip={m.storage_local_fullest_tooltip()}
			class={TILE}
		>
			{#snippet body()}
				<p class={cn(BIG, LEVEL_TEXT[localLevel(result.fullest.pct)])}>
					{fmtPct(result.fullest.pct)}
				</p>
				<Meter class="mt-3" value={result.fullest.pct} />
				<!-- One line: the node's name, cut in the middle, then what is left on it. -->
				<p class={cn(NOTE, 'flex min-w-0')}>
					<LongName name={result.fullest.node} />
					<span class="mx-1 shrink-0" aria-hidden="true">·</span>
					<span class="shrink-0">
						{m.storage_local_fullest_note({ free: fmtBytes(result.fullest.free) })}
					</span>
				</p>
			{/snippet}
		</Tile>
	</div>

	<div class={LAYOUT.full}>
		<Panel title={m.storage_local_node_pools()}>
			{#snippet actions()}
				<ul class="mt-1.5 mr-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
					<li class="flex items-center gap-1.5">
						<span class={cn(SWATCH, 'bg-chart-3')} aria-hidden="true"></span>
						{m.storage_local_pvc_volumes()}
					</li>
					<li class="flex items-center gap-1.5">
						<span class={cn(SWATCH, 'bg-muted-foreground/60')} aria-hidden="true"></span>
						{m.storage_local_other_use()}
					</li>
					<li class="flex items-center gap-1.5">
						<span class={cn(SWATCH, 'bg-muted ring-1 ring-border ring-inset')} aria-hidden="true"
						></span>
						{m.storage_local_free_col()}
					</li>
				</ul>
			{/snippet}
			<div role="table">
				<div role="row" class={cn(ROW, 'min-h-8 text-xs text-muted-foreground')}>
					<span role="columnheader">{m.node()}</span>
					<span class="hidden @2xl/panel:block" aria-hidden="true"></span>
					<span class={NUMBERS}>
						<span role="columnheader">{m.storage_local_pvc_volumes()}</span>
						<span role="columnheader">{m.storage_local_other_use()}</span>
						<span role="columnheader">{m.storage_local_free_col()}</span>
					</span>
				</div>
				{#each result.nodes as node (node.node)}
					<div role="row" class={cn(ROW, 'min-h-12 text-sm last:border-b-0')}>
						<span role="cell" class="flex min-w-0">
							<LongName name={node.node} class="font-mono text-[0.8125rem]" />
						</span>
						<!-- PVC volumes, then other use; what is left of the track is free. -->
						<span
							class="hidden h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted @2xl/panel:flex"
							aria-hidden="true"
						>
							<span class="bg-chart-3" style:width="{(100 * node.volumes) / node.size}%"></span>
							<span class="bg-muted-foreground/60" style:width="{(100 * node.other) / node.size}%"
							></span>
						</span>
						<span class={cn(NUMBERS, NUM, 'text-[0.8125rem]')}>
							<span role="cell">{node.count > 0 ? fmtBytes(node.volumes) : DASH}</span>
							<span role="cell">{fmtBytes(node.other)}</span>
							<span role="cell" class={LEVEL_TEXT[localLevel(node.pct)]}>
								{fmtBytes(node.free)}
							</span>
						</span>
					</div>
				{/each}
			</div>
		</Panel>
	</div>
{/if}
