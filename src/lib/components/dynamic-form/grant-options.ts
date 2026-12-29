import { toast } from 'svelte-sonner';

import { ask, explain } from '$lib/components/grants/api';
import { m } from '$lib/messages';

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
