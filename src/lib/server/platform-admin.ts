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
 * A token says who was a platform admin when it was issued; Keycloak looks it up,
 * so it can refuse someone whose token still says admin.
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
		const refusal = refusalOf(e);
		if (refusal.code === 'failed') console.error('A request about grants failed', e);
		return refuse(STATUS[refusal.code], refusal);
	}
}

const STATUS = { signed_out: 401, revoked: 403, not_found: 404, duplicate: 409, failed: 502 };

export function refusalOf(e: unknown): GrantRefusal & { code: keyof typeof STATUS } {
	if (e instanceof KeycloakError && e.caller === 'signed-in-user') {
		if (e.status === 401) return { code: 'signed_out' };
		if (e.status === 403) return { code: 'revoked' };
		if (e.status === 404) return { code: 'not_found' };
		if (e.status === 409) return { code: 'duplicate' };
	}
	return { code: 'failed', message: e instanceof Error ? e.message : String(e) };
}

export function parseGroupIds(value: unknown): string[] | null {
	const isId = (id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
	return Array.isArray(value) && value.every(isId) ? [...new Set(value as string[])] : null;
}
