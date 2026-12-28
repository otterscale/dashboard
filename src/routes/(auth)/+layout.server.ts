import { redirect } from '@sveltejs/kit';

import * as env from '$app/env/private';
import { userAccess } from '$lib/server/user-access';

import type { LayoutServerLoad } from './$types';

/**
 * Whether the import-cluster wizard's `curl` needs `-k`.
 *
 * NODE_EXTRA_CA_CERTS is set exactly when this dashboard had to be told about a
 * private CA to reach the otterscale API at all. The values URL the wizard hands
 * out is served by that same API, so the operator's `curl` meets the same
 * certificate — without a bundle to point at, since `helm install -f <url>`
 * accepts no TLS options. It is a real process env var read at Node startup, so
 * it can only be observed here, not from the browser.
 */
const agentValuesInsecureTLS = Boolean(env.NODE_EXTRA_CA_CERTS);

export const load: LayoutServerLoad = async ({ locals, params, fetch }) => {
	const session = locals.session;
	if (!session) {
		throw redirect(307, '/');
	}

	return {
		...(await userAccess(fetch, session, params.cluster)),
		agentValuesInsecureTLS
	};
};
