import { json } from '@sveltejs/kit';

import { type GrantRefusal, PLATFORM_ADMIN_GRANT } from '$lib/grants';

import { KeycloakError } from './keycloak-admin';
import type { Session } from './session';
import { signedInUser } from './signed-in-user';

export function refuse(status: number, refusal: GrantRefusal): Response {
	return json(refusal, { status });
}

export function isPlatformAdmin(session: Session): boolean {
	return signedInUser(session).grants.includes(PLATFORM_ADMIN_GRANT);
}

/**
 * Answers a request with `action` when it comes from a platform admin, and turns
 * what fails into a refusal the page can explain. A token says who was a platform
 * admin when it was issued; Keycloak looks it up, so its refusal of the user means
 * that this was taken away since.
 */
export async function asPlatformAdmin(
	session: Session | null,
	action: (session: Session) => Promise<Response>
): Promise<Response> {
	if (!session) return refuse(401, { code: 'signed_out' });
	if (!isPlatformAdmin(session)) return refuse(403, { code: 'not_platform_admin' });

	try {
		return await action(session);
	} catch (e) {
		if (e instanceof KeycloakError && e.caller === 'signed-in-user') {
			if (e.status === 401 || e.status === 403) return refuse(403, { code: 'revoked' });
			if (e.status === 404) return refuse(404, { code: 'not_found' });
			if (e.status === 409) return refuse(409, { code: 'duplicate' });
		}
		console.error('A request about grants failed', e);
		return refuse(502, { code: 'failed', message: e instanceof Error ? e.message : String(e) });
	}
}

/** The IDs in `value`, or null when it is anything but a list of Keycloak IDs. */
export function parseGroupIds(value: unknown): string[] | null {
	const isId = (id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
	return Array.isArray(value) && value.every(isId) ? [...new Set(value as string[])] : null;
}
