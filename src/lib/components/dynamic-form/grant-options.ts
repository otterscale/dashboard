import { toast } from 'svelte-sonner';

import { CLUSTER_GROUP_PREFIX } from '$lib/grants';
import { m } from '$lib/messages';

import type { ComboboxEnumeration } from './widgets/combobox.svelte';

/**
 * The names of the grants for a picker, looked up the first time they are asked
 * for. A failure is shown, because an empty picker would say that there are
 * none, and the next request tries again.
 */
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

/**
 * The groups that a role binding can name: the grants, as the cluster knows
 * them, and whatever is typed, because a cluster has other groups too.
 */
export function clusterGroupOptions(): (typed: string) => Promise<ComboboxEnumeration[]> {
	const grantNames = grantNamesOnce();
	return async (typed) => {
		const groups = (await grantNames()).map((name) => CLUSTER_GROUP_PREFIX + name);
		const other = typed.trim();
		if (other && !groups.includes(other)) groups.push(other);
		return groups.map((name) => ({ id: name, label: name, value: name, disabled: false }));
	};
}
