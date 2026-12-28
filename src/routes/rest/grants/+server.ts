import { json } from '@sveltejs/kit';

import { type ClusterUse, grantNameProblem, parseGrantName, sameUse } from '$lib/grants';
import { findGrantUse } from '$lib/server/grant-usage';
import { createGrant, grantExists, listGrants, reservedGrants } from '$lib/server/grants';
import { asPlatformAdmin, parseGroupIds, refuse } from '$lib/server/platform-admin';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) =>
	asPlatformAdmin(locals.session, async (session) =>
		json({ ...(await listGrants(session)), reserved: reservedGrants() })
	);

/**
 * Creates a grant. A name can still be in use from a grant that was deleted, and
 * its groups would take over that access, so the request says which of those
 * places the person has seen: `confirmed`, as an earlier refusal listed them.
 */
export const POST: RequestHandler = ({ locals, request, fetch }) =>
	asPlatformAdmin(locals.session, async (session) => {
		const body = (await request.json().catch(() => null)) as {
			name?: unknown;
			groups?: unknown;
			confirmed?: ClusterUse[];
		} | null;
		const groups = parseGroupIds(body?.groups);
		if (typeof body?.name !== 'string' || !groups) {
			return refuse(400, { code: 'invalid', message: 'Expected a name and a list of group IDs' });
		}

		const reserved = reservedGrants();
		const name = parseGrantName(body.name, reserved);
		if (!name) {
			const problem = grantNameProblem(body.name, reserved)!;
			return refuse(400, { code: 'name', problem });
		}
		if (await grantExists(session, name)) return refuse(409, { code: 'duplicate' });

		const uses = (await findGrantUse(fetch, name)).filter(({ state }) => state !== 'unused');
		if (!sameUse(uses, confirmedUses(body.confirmed))) {
			return refuse(409, { code: 'confirm', uses });
		}

		return json({ failed: await createGrant(session, name, groups) }, { status: 201 });
	});

function confirmedUses(value: unknown): ClusterUse[] {
	return Array.isArray(value) ? value : [];
}
