<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';

	import * as Alert from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Spinner } from '$lib/components/ui/spinner';
	import type { ClusterUse, Grant } from '$lib/grants';
	import { m } from '$lib/messages';

	import { ask, explain, grantPath } from './api';
	import ClusterUses from './cluster-uses.svelte';

	let { grant, onclose, ondeleted }: { grant: Grant; onclose: () => void; ondeleted: () => void } =
		$props();

	let uses = $state.raw<ClusterUse[] | null>(null);
	const used = $derived(uses?.some(({ state }) => state === 'used'));
	let failure = $state('');
	let deleting = $state(false);

	onMount(async () => {
		const answer = await ask<{ uses: ClusterUse[] }>(grantPath(grant.name));
		if (answer.ok) uses = answer.data.uses;
		else failure = explain(answer.refusal);
	});

	async function remove() {
		deleting = true;
		failure = '';
		const answer = await ask(grantPath(grant.name), {
			method: 'DELETE',
			body: { confirmed: uses }
		});
		deleting = false;
		if (answer.ok) {
			toast.success(m.grants_deleted({ name: grant.name }));
			ondeleted();
			return;
		}
		failure = explain(answer.refusal);
		// The clusters changed since they were shown: show them as they are now.
		if (answer.refusal.code === 'confirm' || answer.refusal.code === 'in_use') {
			uses = answer.refusal.uses;
		}
	}
</script>

<Dialog.Root
	open
	onOpenChange={(isOpen) => {
		if (!isOpen) onclose();
	}}
>
	<Dialog.Content class="max-h-[95vh] overflow-y-auto sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title class="wrap-anywhere"
				>{m.grants_delete_title({ name: grant.name })}</Dialog.Title
			>
			<Dialog.Description>
				{used ? m.grants_delete_blocked() : m.grants_delete_description()}
			</Dialog.Description>
		</Dialog.Header>

		{#if uses}
			<ClusterUses {uses} />
		{:else if !failure}
			<p class="flex items-center gap-2 text-sm text-muted-foreground">
				<Spinner />
				{m.grants_checking_clusters()}
			</p>
		{/if}
		{#if failure}
			<Alert.Root variant="destructive">
				<Alert.Description>{failure}</Alert.Description>
			</Alert.Root>
		{/if}

		<Dialog.Footer>
			<Button variant="outline" onclick={onclose}>{m.cancel()}</Button>
			{#if !used}
				<Button variant="destructive" disabled={!uses || deleting} onclick={remove}>
					{#if deleting}<Spinner data-icon="inline-start" />{/if}
					{m.grants_delete_confirm()}
				</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
