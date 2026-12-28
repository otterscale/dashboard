<script lang="ts">
	import { resolve } from '$app/paths';
	import Grants from '$lib/components/grants/grants.svelte';
	import { m } from '$lib/messages';
	import { breadcrumbs } from '$lib/stores';

	// Set breadcrumbs navigation
	breadcrumbs.set([
		{
			title: m.grants_title(),
			url: resolve('/(auth)/grants')
		}
	]);
</script>

<svelte:head>
	<title>{m.grants_title()} - {m.site_title()}</title>
</svelte:head>

<Grants />
