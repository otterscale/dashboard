<script lang="ts">
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import SquareTerminalIcon from '@lucide/svelte/icons/square-terminal';
	import type { Component } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	import { page } from '$app/state';
	import * as Collapsible from '$lib/components/ui/collapsible';
	import * as Sidebar from '$lib/components/ui/sidebar';
	import { useSidebar } from '$lib/components/ui/sidebar';
	import * as Tabs from '$lib/components/ui/tabs';

	type NavItem = {
		title: string;
		url?: string;
		icon?: Component;
		isActive?: boolean;
		items?: {
			title: string;
			url?: string;
			disabled?: boolean;
		}[];
	};

	let {
		platformLabel,
		platformItems,
		kubernetesLabel,
		kubernetesItems
	}: {
		platformLabel: string;
		platformItems: NavItem[];
		kubernetesLabel: string;
		kubernetesItems: NavItem[];
	} = $props();

	const sidebar = useSidebar();

	const currentUrl = $derived(page.url.pathname + page.url.search);

	// Items without a query string point at a dedicated page, so match on the
	// pathname alone: such pages may append their own search parameters after
	// loading. Items with a query string all share a single pathname, so only a
	// full match tells them apart.
	function matchesUrl(url: string | undefined): boolean {
		if (!url) return false;
		return url.includes('?') ? url === currentUrl : url === page.url.pathname;
	}

	function matchesCurrentUrl(items: NavItem[]): boolean {
		return items.some(
			(item) => matchesUrl(item.url) || item.items?.some((subItem) => matchesUrl(subItem.url))
		);
	}

	// Groups the user opened or closed by hand, by title. A group without an entry
	// follows the current page.
	const toggledGroups = new SvelteMap<string, boolean>();

	function isGroupOpen(item: NavItem): boolean {
		return (
			toggledGroups.get(item.title) ??
			(item.isActive || (item.items?.some((subItem) => matchesUrl(subItem.url)) ?? false))
		);
	}

	// The icon rail hides every sub-menu, so a click on a group there would toggle
	// something nobody can see. Expand the sidebar and show that group instead.
	function setGroupOpen(item: NavItem, open: boolean) {
		if (sidebar.state === 'collapsed' && !sidebar.isMobile) {
			sidebar.setOpen(true);
			toggledGroups.set(item.title, true);
			return;
		}
		toggledGroups.set(item.title, open);
	}

	let activeIndex = $state(0);

	$effect(() => {
		if (matchesCurrentUrl(kubernetesItems)) {
			activeIndex = 1;
		} else if (matchesCurrentUrl(platformItems)) {
			activeIndex = 0;
		}
	});

	const views = $derived([
		{ label: platformLabel, icon: LayersIcon, items: platformItems },
		{ label: kubernetesLabel, icon: SquareTerminalIcon, items: kubernetesItems }
	]);
	const currentView = $derived(views[activeIndex]);
</script>

<Sidebar.Group>
	<Tabs.Root
		value={String(activeIndex)}
		onValueChange={(value) => (activeIndex = Number(value))}
		class="group-data-[collapsible=icon]:hidden"
	>
		<!-- No track: the unselected tab sits on the sidebar itself, the selected one is a white
		     chip with a soft shadow. -->
		<Tabs.List class="w-full bg-transparent">
			{#each views as view, index (index)}
				<Tabs.Trigger value={String(index)}>
					{view.label}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
	</Tabs.Root>
</Sidebar.Group>

<Sidebar.Group>
	<Sidebar.Menu>
		{#each currentView.items as item (item.title)}
			{#if item.items && item.items.length > 0}
				<Collapsible.Root
					bind:open={() => isGroupOpen(item), (open) => setGroupOpen(item, open)}
					class="group/collapsible"
				>
					{#snippet child({ props })}
						<Sidebar.MenuItem {...props}>
							<Collapsible.Trigger>
								{#snippet child({ props })}
									<Sidebar.MenuButton {...props} tooltipContent={item.title}>
										{#if item.icon}
											<item.icon />
										{/if}
										<span>{item.title}</span>
										<ChevronRightIcon
											class="ms-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
										/>
									</Sidebar.MenuButton>
								{/snippet}
							</Collapsible.Trigger>
							<Collapsible.Content>
								<Sidebar.MenuSub>
									{#each item.items as subItem (subItem.title)}
										<Sidebar.MenuSubItem>
											<Sidebar.MenuSubButton
												isActive={matchesUrl(subItem.url)}
												aria-disabled={subItem.disabled}
											>
												{#snippet child({ props })}
													<!-- eslint-disable svelte/no-navigation-without-resolve -->
													<a href={subItem.disabled ? undefined : subItem.url} {...props}>
														<span>{subItem.title}</span>
													</a>
													<!-- eslint-enable svelte/no-navigation-without-resolve -->
												{/snippet}
											</Sidebar.MenuSubButton>
										</Sidebar.MenuSubItem>
									{/each}
								</Sidebar.MenuSub>
							</Collapsible.Content>
						</Sidebar.MenuItem>
					{/snippet}
				</Collapsible.Root>
			{:else}
				<Sidebar.MenuItem>
					<Sidebar.MenuButton isActive={matchesUrl(item.url)} tooltipContent={item.title}>
						{#snippet child({ props })}
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a href={item.url} {...props}>
								{#if item.icon}
									<item.icon />
								{/if}
								<span>{item.title}</span>
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/snippet}
					</Sidebar.MenuButton>
				</Sidebar.MenuItem>
			{/if}
		{/each}
	</Sidebar.Menu>
</Sidebar.Group>
