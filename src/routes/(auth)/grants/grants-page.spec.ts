import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ KEYCLOAK_CLIENT_ID: 'dashboard' }));

import { load } from './+page.server';

function open(roles: string[] | null) {
	const claims = { resource_access: { dashboard: { roles } } };
	const accessToken = `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
	const session = roles && { user: {}, tokenSet: { accessToken } };
	return () => load({ locals: { session } } as unknown as Parameters<typeof load>[0]);
}

describe('the page of grants', () => {
	it('is for platform admins only', () => {
		expect(open(['admin'])).not.toThrow();
		for (const roles of [['qa', 'registry_admin'], [], null]) {
			expect(open(roles)).toThrow(expect.objectContaining({ status: 403 }));
		}
	});
});
