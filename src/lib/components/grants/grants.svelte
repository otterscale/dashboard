<script lang="ts">
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { onMount } from 'svelte';

	import * as Alert from '$lib/components/ui/alert';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Table from '$lib/components/ui/table';
	import type { Grant } from '$lib/grants';
	import { m } from '$lib/messages';
	import type { GrantList } from '$lib/server/grants';

	import { ask, explain } from './api';
	import DeleteGrant from './delete-grant.svelte';
	import GrantForm from './grant-form.svelte';
	import GroupLabel from './group-label.svelte';

	let list = $state.raw<(GrantList & { reserved: string[] }) | null>(null);
	let failure = $state('');
	let dialog = $state.raw<
		{ kind: 'create' } | { kind: 'edit'; grant: Grant } | { kind: 'delete'; grant: Grant } | null
	>(null);

	async function load() {
		const answer = await ask<GrantList & { reserved: string[] }>('/rest/grants');
		list = answer.ok ? answer.data : null;
		failure = answer.ok ? '' : explain(answer.refusal);
	}
	onMount(load);

	const close = () => (dialog = null);
	function changed() {
		close();
		load();
	}
</script>

<div class="flex flex-col gap-6 py-4">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="flex max-w-2xl flex-col gap-1">
			<h1 class="text-2xl font-semibold">{m.grants_title()}</h1>
			<p class="text-sm text-muted-foreground">{m.grants_description()}</p>
		</div>
		{#if list}
			<Button onclick={() => (dialog = { kind: 'create' })}>
				<PlusIcon data-icon="inline-start" />
				{m.grants_create()}
			</Button>
		{/if}
	</div>

	{#if failure}
		<Alert.Root variant="destructive">
			<Alert.Description>{failure}</Alert.Description>
		</Alert.Root>
	{:else if !list}
		<Skeleton class="h-40 w-full" />
	{:else}
		{#if list.unusable.length > 0}
			<Alert.Root>
				<Alert.Description>
					{m.grants_unusable({ names: list.unusable.join(', ') })}
				</Alert.Description>
			</Alert.Root>
		{/if}

		{#if list.grants.length === 0}
			<Empty.Root class="border">
				<Empty.Header>
					<Empty.Title>{m.grants_empty_title()}</Empty.Title>
					<Empty.Description>{m.grants_empty_description()}</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head class="w-1/3">{m.workspace_group_grant()}</Table.Head>
						<Table.Head>{m.grants_groups()}</Table.Head>
						<Table.Head class="w-24"></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each list.grants as grant (grant.name)}
						<Table.Row>
							<Table.Cell class="align-top font-medium wrap-anywhere whitespace-normal">
								{grant.name}
							</Table.Cell>
							<Table.Cell class="align-top whitespace-normal">
								<div class="flex flex-col items-start gap-2">
									{#each grant.groups as group (group.id)}
										<GroupLabel {group} />
									{:else}
										<Badge variant="outline">{m.grants_unassigned()}</Badge>
									{/each}
								</div>
							</Table.Cell>
							<Table.Cell class="text-end align-top">
								<Button
									variant="ghost"
									size="icon"
									aria-label={m.grants_edit_title({ name: grant.name })}
									onclick={() => (dialog = { kind: 'edit', grant })}
								>
									<PencilIcon />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									aria-label={m.grants_delete_title({ name: grant.name })}
									onclick={() => (dialog = { kind: 'delete', grant })}
								>
									<Trash2Icon />
								</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	{/if}
</div>

{#if list && (dialog?.kind === 'create' || dialog?.kind === 'edit')}
	<GrantForm
		grant={dialog.kind === 'edit' ? dialog.grant : undefined}
		taken={[...list.grants.map(({ name }) => name), ...list.unusable]}
		reserved={list.reserved}
		onclose={close}
		onsaved={changed}
	/>
{:else if dialog?.kind === 'delete'}
	<DeleteGrant grant={dialog.grant} onclose={close} ondeleted={changed} />
{/if}
