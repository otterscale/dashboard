import { toast } from 'svelte-sonner';

import { ask, explain } from '$lib/components/grants/api';
import { CLUSTER_GROUP_PREFIX } from '$lib/grants';
import { m } from '$lib/messages';

import type { ComboboxEnumeration } from './widgets/combobox.svelte';

/** Reads the grants once. A failure is thrown with the text to show, and read again the next time. */
export function grantNamesOnce(): () => Promise<string[]> {
	let names: Promise<string[]> | undefined;
	return () =>
		(names ??= fetchGrantNames().catch((error) => {
			names = undefined;
			toast.error(error.message, { id: 'grants-load-failed' });
			throw error;
		}));
}

async function fetchGrantNames(): Promise<string[]> {
	const answer = await ask<string[]>('/rest/grant-names');
	if (!answer.ok) throw new Error(m.grants_load_failed({ reason: explain(answer.refusal) }));
	return answer.data;
}

export function clusterGroupOptions(): (typed: string) => Promise<ComboboxEnumeration[]> {
	const grantNames = grantNamesOnce();
	return async (typed) => {
		const other = typed.trim();
		const grants = await grantNames().catch((error) => {
			if (other) return [];
			throw error;
		});
		const groups = grants.map((name) => CLUSTER_GROUP_PREFIX + name);
		if (other && !groups.includes(other)) groups.push(other);
		return groups.map((name) => ({ id: name, label: name, value: name, disabled: false }));
	};
}
