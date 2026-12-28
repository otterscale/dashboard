import { json } from '@sveltejs/kit';

import { type ClusterUse, type GrantName, grantNameProblem, sameUse } from '$lib/grants';
import { findGrantUse } from '$lib/server/grant-usage';
import { deleteGrant, reservedGrants, setGrantGroups } from '$lib/server/grants';
import { asPlatformAdmin, parseGroupIds, refuse } from '$lib/server/platform-admin';
import type { Session } from '$lib/server/session';

import type { RequestHandler } from './$types';

function onGrant(
	session: Session | null,
	name: string,
	action: (session: Session, name: GrantName) => Promise<Response>
): Promise<Response> {
	return asPlatformAdmin(session, async (admin) => {
		const problem = grantNameProblem(name, reservedGrants());
		return problem ? refuse(400, { code: 'name', problem }) : action(admin, name as GrantName);
	});
}

export const GET: RequestHandler = ({ locals, params, fetch }) =>
	onGrant(locals.session, params.name, async (_, name) =>
		json({ uses: await findGrantUse(fetch, name) })
	);

export const PATCH: RequestHandler = ({ locals, params, request }) =>
	onGrant(locals.session, params.name, async (session, name) => {
		const body = (await request.json().catch(() => null)) as {
			add?: unknown;
			remove?: unknown;
		} | null;
		const add = parseGroupIds(body?.add);
		const remove = parseGroupIds(body?.remove);
		if (!add || !remove) {
			return refuse(400, { code: 'invalid', message: 'Expected two lists of group IDs' });
		}
		return json({ failed: await setGrantGroups(session, name, { add, remove }) });
	});

export const DELETE: RequestHandler = ({ locals, params, request, fetch }) =>
	onGrant(locals.session, params.name, async (session, name) => {
		const body = (await request.json().catch(() => null)) as { confirmed?: unknown } | null;
		const uses = await findGrantUse(fetch, name);
		if (uses.some(({ state }) => state === 'used')) return refuse(409, { code: 'in_use', uses });

		const confirmed = body?.confirmed;
		if (!Array.isArray(confirmed) || !sameUse(uses, confirmed as ClusterUse[])) {
			return refuse(409, { code: 'confirm', uses });
		}
		await deleteGrant(session, name);
		return new Response(null, { status: 204 });
	});
