<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { onDestroy } from 'svelte';

	import { Button } from '$lib/components/ui/button';
	import * as Command from '$lib/components/ui/command';
	import * as Field from '$lib/components/ui/field';
	import * as Item from '$lib/components/ui/item';
	import * as Popover from '$lib/components/ui/popover';
	import type { GroupRef } from '$lib/grants';
	import { m } from '$lib/messages';
	import type { GroupSearch } from '$lib/server/grants';

	import { ask, explain } from './api';
	import GroupLabel from './group-label.svelte';

	let { groups = $bindable() }: { groups: GroupRef[] } = $props();

	let open = $state(false);
	let text = $state('');
	let found = $state<GroupSearch | null>(null);
	let failure = $state('');
	let request: AbortController | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const offered = $derived(
		found?.groups.filter(({ id }) => !groups.some((group) => group.id === id)) ?? []
	);

	function stop() {
		clearTimeout(timer);
		request?.abort();
	}
	onDestroy(stop);

	function search(delay: number) {
		stop();
		timer = setTimeout(async () => {
			const { signal } = (request = new AbortController());
			const answer = await ask<GroupSearch>(`/rest/groups?search=${encodeURIComponent(text)}`, {
				signal
			});
			if (signal.aborted) return;
			found = answer.ok ? answer.data : null;
			failure = answer.ok ? '' : explain(answer.refusal);
		}, delay);
	}
</script>

<Field.Field>
	<Field.FieldLabel>{m.grants_groups()}</Field.FieldLabel>
	<Field.FieldDescription>{m.grants_primary_group_note()}</Field.FieldDescription>

	{#if groups.length > 0}
		<div class="flex max-h-60 flex-col gap-2 overflow-y-auto">
			{#each groups as group (group.id)}
				<Item.Root variant="outline" size="sm">
					<Item.Content class="min-w-0"><GroupLabel {group} /></Item.Content>
					<Item.Actions>
						<Button
							variant="ghost"
							size="icon"
							onclick={() => (groups = groups.filter(({ id }) => id !== group.id))}
							aria-label={m.grants_remove_group({ name: group.name })}
						>
							<XIcon />
						</Button>
					</Item.Actions>
				</Item.Root>
			{/each}
		</div>
	{/if}

	<Popover.Root
		bind:open
		onOpenChange={(isOpen) => {
			if (isOpen) search(0);
		}}
	>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" class="w-full justify-start">
					<PlusIcon data-icon="inline-start" />
					{m.grants_add_group()}
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-96 p-0" align="start">
			<Command.Root shouldFilter={false}>
				<Command.Input
					placeholder={m.grants_search_groups()}
					bind:value={text}
					oninput={() => search(250)}
				/>
				<Command.List>
					{#if failure}
						<p class="p-4 text-sm text-destructive">{failure}</p>
					{:else if !found}
						<Command.Loading class="p-4 text-sm">{m.import_cluster_searching()}</Command.Loading>
					{:else}
						<Command.Empty>{m.grants_no_groups_found()}</Command.Empty>
						<Command.Group>
							{#each offered as group (group.id)}
								<Command.Item
									value={group.id}
									onSelect={() => {
										groups = [...groups, group];
										open = false;
									}}
								>
									<GroupLabel {group} />
								</Command.Item>
							{/each}
						</Command.Group>
						{#if found.more}
							<p class="px-4 py-2 text-xs text-muted-foreground">{m.grants_more_groups()}</p>
						{/if}
					{/if}
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>
</Field.Field>
