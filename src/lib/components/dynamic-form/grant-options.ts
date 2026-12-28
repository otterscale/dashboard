import { toast } from 'svelte-sonner';

import { CLUSTER_GROUP_PREFIX } from '$lib/grants';
import { m } from '$lib/messages';

import type { ComboboxEnumeration } from './widgets/combobox.svelte';

export function grantNamesOnce(): () => Promise<string[]> {
	let names: Promise<string[]> | undefined;
	return () =>
		(names ??= fetchGrantNames().catch((error) => {
			console.error('Failed to list the grants:', error);
			toast.error(m.grants_load_failed(), { id: 'grants-load-failed' });
			names = undefined;
			return [];
		}));
}

async function fetchGrantNames(): Promise<string[]> {
	const response = await fetch('/rest/grant-names');
	if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
	return response.json();
}

export function clusterGroupOptions(): (typed: string) => Promise<ComboboxEnumeration[]> {
	const grantNames = grantNamesOnce();
	return async (typed) => {
		const groups = (await grantNames()).map((name) => CLUSTER_GROUP_PREFIX + name);
		const other = typed.trim();
		if (other && !groups.includes(other)) groups.push(other);
		return groups.map((name) => ({ id: name, label: name, value: name, disabled: false }));
	};
}
