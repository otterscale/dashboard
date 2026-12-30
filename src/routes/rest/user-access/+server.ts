import { error, json } from '@sveltejs/kit';

import { reviewRules } from '$lib/server/rules-review';
import { userAccess } from '$lib/server/user-access';
import type { RefreshedAccess } from '$lib/user-access';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, fetch }) => {
	if (!locals.session) {
		error(401, 'Unauthorized');
	}
	const cluster = url.searchParams.get('cluster') || undefined;
	const namespace = url.searchParams.get('namespace');
	const [access, rules] = await Promise.all([
		userAccess(fetch, locals.session, cluster),
		cluster && namespace ? rulesOrNull(fetch, cluster, namespace) : undefined
	]);
	return json({ ...access, rules } satisfies RefreshedAccess);
};

async function rulesOrNull(svelteFetch: typeof fetch, cluster: string, namespace: string) {
	try {
		return await reviewRules(svelteFetch, cluster, namespace);
	} catch (e) {
		console.error(`Failed to refresh the rules of ${namespace} on ${cluster}:`, e);
		return null;
	}
}
