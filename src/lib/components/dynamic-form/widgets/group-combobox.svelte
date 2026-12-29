<script lang="ts" module>
	import '@sjsf/form/fields/extra-widgets/combobox';

	import type { ButtonProps } from '$lib/components/ui/button/button.svelte';
	import type { GroupRef, GroupSearch } from '$lib/groups';

	declare module '@sjsf/form' {
		interface UiOptions {
			TailoredGroupComboboxOnSelect?: (group: GroupRef) => void;
			TailoredGroupComboboxTaken?: () => (string | undefined)[];
			TailoredGroupComboboxProblem?: (id: string) => string | undefined;
		}
	}
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import SearchXIcon from '@lucide/svelte/icons/search-x';
	import {
		ariaInvalidProp,
		type ComponentProps,
		composeProps,
		disabledProp,
		getFormContext,
		handlersAttachment,
		retrieveUiOption
	} from '@sjsf/form';
	import { onDestroy, tick } from 'svelte';

	import Button from '$lib/components/ui/button/button.svelte';
	import * as Command from '$lib/components/ui/command/index.js';
	import * as Empty from '$lib/components/ui/empty/index.js';
	import * as Item from '$lib/components/ui/item';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { m } from '$lib/messages';
	import { cn } from '$lib/utils.js';

	import { groupProblem, searchGroups } from './group-combobox';

	const ctx = getFormContext();

	let { value = $bindable(), config, handlers }: ComponentProps['comboboxWidget'] = $props();
	const { ...buttonHandlers } = $derived(handlers);

	const onSelect = $derived(retrieveUiOption(ctx, config, 'TailoredGroupComboboxOnSelect'));
	const taken = $derived(retrieveUiOption(ctx, config, 'TailoredGroupComboboxTaken'));
	const problemOf = $derived(retrieveUiOption(ctx, config, 'TailoredGroupComboboxProblem'));
	const problem = $derived(value && problemOf?.(value as string));

	let searchTerm = $state('');
	let found = $state<GroupSearch | null>(null);
	let failure = $state('');
	const offered = $derived(
		found?.groups.filter(({ id }) => id === value || !taken?.().includes(id)) ?? []
	);

	let request: AbortController | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	function stop() {
		clearTimeout(timer);
		request?.abort();
	}
	onDestroy(stop);
	function search(delay: number) {
		stop();
		// Enter would pick from the answer to the previous text.
		found = null;
		failure = '';
		const { signal } = (request = new AbortController());
		timer = setTimeout(async () => {
			try {
				found = await searchGroups(searchTerm, signal);
			} catch (error) {
				if (signal.aborted) return;
				failure = m.groups_load_failed({ reason: (error as Error).message });
			}
		}, delay);
	}

	let open = $state(false);
	let triggerReference = $state<HTMLButtonElement>(null!);
	function closeAndFocusTrigger() {
		open = false;
		tick().then(() => {
			triggerReference?.focus();
		});
	}
</script>

<Popover.Root
	bind:open
	onOpenChange={(isOpen) => {
		if (isOpen) search(0);
	}}
	onOpenChangeComplete={(isOpen) => {
		if (!isOpen) searchTerm = '';
	}}
>
	<Popover.Trigger
		class="w-full justify-between"
		bind:ref={triggerReference}
		{...disabledProp({}, config, ctx)}
	>
		{#snippet child({ props })}
			<Button
				{...composeProps(
					ctx,
					config,
					{
						variant: 'outline',
						...props,
						role: 'combobox',
						'aria-expanded': open
					} satisfies ButtonProps,
					handlersAttachment(buttonHandlers),
					ariaInvalidProp
				)}
			>
				<span class="min-w-0 flex-1 truncate text-left">
					{value ?? m.workspace_group()}
				</span>
				<ChevronsUpDown class="ml-2 size-4 shrink-0 opacity-50" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-(--bits-popover-anchor-width) min-w-xs p-0">
		<Command.Root shouldFilter={false}>
			<Command.Input
				placeholder={m.groups_search()}
				bind:value={searchTerm}
				oninput={() => search(300)}
			/>
			<Command.List>
				{#if failure}
					<p class="p-4 text-sm text-destructive">{failure}</p>
				{:else if !found}
					<Command.Loading class="p-4 text-sm">{m.import_cluster_searching()}</Command.Loading>
				{:else if offered.length === 0}
					<Empty.Root>
						<Empty.Header>
							<Empty.Media>
								<SearchXIcon />
							</Empty.Media>
							<Empty.Description>{m.groups_none_found()}</Empty.Description>
						</Empty.Header>
					</Empty.Root>
				{:else}
					<Command.Group>
						{#each offered as group (group.id)}
							{@const problem = groupProblem(group)}
							<Command.Item
								value={group.id}
								onSelect={() => {
									value = group.id;
									onSelect?.(group);
									closeAndFocusTrigger();
								}}
							>
								<Check class={cn('mr-2 size-4', value !== group.id && 'invisible')} />
								<Item.Root class="w-full p-0">
									<Item.Content class="gap-0 text-start text-xs wrap-anywhere">
										<Item.Title class="text-xs">{group.name}</Item.Title>
										<span class="text-muted-foreground">{group.ou}</span>
										<span class="text-muted-foreground">{group.id}</span>
										{#if problem}
											<span class="text-destructive">{problem}</span>
										{/if}
									</Item.Content>
								</Item.Root>
							</Command.Item>
						{/each}
					</Command.Group>
					{#if found.more}
						<p class="px-4 py-2 text-xs text-muted-foreground">{m.groups_more()}</p>
					{/if}
				{/if}
			</Command.List>
		</Command.Root>
	</Popover.Content>
</Popover.Root>
{#if problem}
	<p class="text-xs text-destructive">{problem}</p>
{/if}
