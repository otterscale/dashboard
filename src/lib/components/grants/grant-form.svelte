<script lang="ts">
	import { toast } from 'svelte-sonner';

	import * as Alert from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import {
		type ClusterUse,
		type Grant,
		grantNameProblem,
		type GrantRefusal,
		type GroupRef,
		suggestGrantName
	} from '$lib/grants';
	import { m } from '$lib/messages';

	import { type Answer, ask, explain, explainName, grantPath } from './api';
	import ClusterUses from './cluster-uses.svelte';
	import GroupPicker from './group-picker.svelte';

	let {
		grant,
		taken,
		reserved,
		onclose,
		onsaved
	}: {
		/** The grant to change the groups of, or none to create one. */
		grant?: Grant;
		/** The names that exist. */
		taken: string[];
		reserved: string[];
		onclose: () => void;
		onsaved: () => void;
	} = $props();

	// The dialog is made anew for each grant, so its first values are the ones to edit.
	// svelte-ignore state_referenced_locally
	const before = grant?.groups ?? [];
	let groups = $state.raw<GroupRef[]>(before);

	// Follows the first group until somebody types a name.
	let typed = $state<string | null>(null);
	const name = $derived(typed ?? (groups[0] ? suggestGrantName(groups[0].name) : ''));
	const problem = $derived.by(() => {
		if (grant || (typed === null && groups.length === 0)) return '';
		const broken = grantNameProblem(name, reserved);
		if (broken) return explainName(broken);
		return taken.includes(name) ? m.grants_name_duplicate() : '';
	});

	/** Where a new name is still used, as the server listed it for this name. */
	let toConfirm = $state.raw<{ name: string; uses: ClusterUse[] } | null>(null);
	const uses = $derived(toConfirm?.name === name ? toConfirm.uses : null);

	let failure = $state('');
	let saving = $state(false);

	function save(): Promise<Answer<{ failed: string[] }>> {
		if (!grant) {
			const body = { name, groups: groups.map(({ id }) => id), confirmed: uses ?? [] };
			return ask('/rest/grants', { method: 'POST', body });
		}
		const without = (all: GroupRef[], others: GroupRef[]) =>
			all.map(({ id }) => id).filter((id) => !others.some((other) => other.id === id));
		const body = { add: without(groups, before), remove: without(before, groups) };
		return ask(grantPath(grant.name), { method: 'PATCH', body });
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (saving) return;
		saving = true;
		failure = '';
		const answer = await save();
		saving = false;
		if (!answer.ok) return refused(answer.refusal);

		const failed = answer.data.failed.map(
			(id) => [...groups, ...before].find((group) => group.id === id)?.name ?? id
		);
		if (failed.length > 0) {
			toast.warning(m.grants_partly_saved({ name, groups: failed.join(', ') }), {
				duration: Infinity,
				closeButton: true
			});
		} else {
			toast.success(grant ? m.grants_saved({ name: grant.name }) : m.grants_created({ name }));
		}
		onsaved();
	}

	function refused(refusal: GrantRefusal) {
		if (refusal.code === 'confirm') toConfirm = { name, uses: refusal.uses };
		else failure = explain(refusal);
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
			<Dialog.Title class="wrap-anywhere">
				{grant ? m.grants_edit_title({ name: grant.name }) : m.grants_create_title()}
			</Dialog.Title>
			<Dialog.Description>
				{grant ? m.grants_edit_description() : m.grants_create_description()}
			</Dialog.Description>
		</Dialog.Header>

		<form class="flex flex-col gap-6" onsubmit={submit}>
			<GroupPicker bind:groups />

			{#if !grant}
				<Field.Field data-invalid={!!problem}>
					<Field.FieldLabel for="grant-name">{m.grants_name()}</Field.FieldLabel>
					<Input
						id="grant-name"
						value={name}
						oninput={(e) => (typed = e.currentTarget.value)}
						aria-invalid={!!problem}
						autocomplete="off"
					/>
					<Field.FieldDescription>{m.grants_name_description()}</Field.FieldDescription>
					{#if problem}
						<Field.FieldError>{problem}</Field.FieldError>
					{/if}
				</Field.Field>
			{/if}

			{#if uses}
				<Alert.Root variant="destructive">
					<Alert.Title>{m.grants_create_confirm_title()}</Alert.Title>
					<Alert.Description>{m.grants_create_confirm_description()}</Alert.Description>
				</Alert.Root>
				<ClusterUses {uses} />
			{/if}
			{#if failure}
				<Alert.Root variant="destructive">
					<Alert.Description>{failure}</Alert.Description>
				</Alert.Root>
			{/if}

			<Dialog.Footer>
				<Button variant="outline" onclick={onclose}>{m.cancel()}</Button>
				<Button type="submit" disabled={saving || !!problem || (!grant && !name)}>
					{#if saving}<Spinner data-icon="inline-start" />{/if}
					{#if grant}
						{m.grants_save()}
					{:else}
						{uses ? m.grants_create_anyway() : m.grants_create()}
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
