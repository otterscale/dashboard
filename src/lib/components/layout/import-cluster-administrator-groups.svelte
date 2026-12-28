<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import UsersIcon from '@lucide/svelte/icons/users';
	import XIcon from '@lucide/svelte/icons/x';

	import { grantNamesOnce } from '$lib/components/dynamic-form/grant-options';
	import { Button } from '$lib/components/ui/button';
	import * as Command from '$lib/components/ui/command';
	import * as Field from '$lib/components/ui/field';
	import * as Item from '$lib/components/ui/item';
	import * as Popover from '$lib/components/ui/popover';
	import { m } from '$lib/messages';
	import { cn } from '$lib/utils';

	let {
		grants = $bindable([])
	}: {
		grants: string[];
	} = $props();

	let open = $state(false);
	let names = $state<string[] | null>(null);
	let failure = $state('');
	const grantNames = grantNamesOnce();

	async function handleOpenChange(isOpen: boolean) {
		if (!isOpen) return;
		failure = '';
		try {
			names = await grantNames();
		} catch (error) {
			failure = (error as Error).message;
		}
	}

	function toggle(name: string) {
		grants = grants.includes(name) ? grants.filter((grant) => grant !== name) : [...grants, name];
		open = false;
	}
</script>

<Field.Field>
	<Field.FieldLabel>{m.import_cluster_administrator_groups()}</Field.FieldLabel>
	<Field.FieldDescription>
		{m.import_cluster_administrator_groups_description()}
	</Field.FieldDescription>

	{#if grants.length > 0}
		<div class="flex flex-col gap-2">
			{#each grants as name (name)}
				<Item.Root variant="outline">
					<Item.Media variant="icon">
						<UsersIcon />
					</Item.Media>
					<Item.Content class="min-w-0">
						<Item.Title class="wrap-anywhere">{name}</Item.Title>
					</Item.Content>
					<Item.Actions>
						<Button
							variant="ghost"
							size="icon"
							onclick={() => toggle(name)}
							aria-label={m.import_cluster_remove_user({ name })}
						>
							<XIcon />
						</Button>
					</Item.Actions>
				</Item.Root>
			{/each}
		</div>
	{/if}

	<Popover.Root bind:open onOpenChange={handleOpenChange}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" class="w-full justify-start">
					<PlusIcon data-icon="inline-start" />
					{m.import_cluster_add_administrator_group()}
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-80 p-0" align="start">
			<Command.Root>
				<Command.Input placeholder={m.workspace_select_grant()} />
				<Command.List>
					{#if failure}
						<p class="p-4 text-sm text-destructive">{failure}</p>
					{:else if names === null}
						<Command.Loading>{m.import_cluster_searching()}</Command.Loading>
					{:else}
						<Command.Empty>{m.grants_none_found()}</Command.Empty>
						<Command.Group>
							{#each names as name (name)}
								<Command.Item value={name} onSelect={() => toggle(name)}>
									<CheckIcon
										class={cn('mr-2 size-4', !grants.includes(name) && 'text-transparent')}
									/>
									<span class="wrap-anywhere">{name}</span>
								</Command.Item>
							{/each}
						</Command.Group>
					{/if}
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>
</Field.Field>
