import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_REALM_URL: 'https://sso.example.com/auth/realms/otterscale',
	KEYCLOAK_CLIENT_ID: 'dashboard',
	KEYCLOAK_CLIENT_SECRET: 'secret'
}));

import { asServiceAccount, asSignedInUser, KeycloakError } from './keycloak-admin';
import type { Session } from './session';

const ADMIN = 'https://sso.example.com/auth/admin/realms/otterscale';
const session = { tokenSet: { accessToken: 'user-token' } } as Session;
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.stubGlobal('fetch', fetchMock);
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	fetchMock.mockReset();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const calls = () =>
	fetchMock.mock.calls.map(([url, init]) => ({
		url: String(url),
		method: init?.method,
		token: new Headers(init?.headers).get('Authorization')
	}));

describe('the Keycloak Admin API', () => {
	it('is called with the token of whoever was named', async () => {
		fetchMock.mockImplementation(async (url) =>
			Response.json(String(url).endsWith('/token') ? { access_token: 'own-token' } : [])
		);
		await asSignedInUser(session).get(['groups'], { max: 5 });
		await (await asServiceAccount()).get(['groups']);
		expect(calls()).toEqual([
			{ url: `${ADMIN}/groups?max=5`, method: 'GET', token: 'Bearer user-token' },
			{
				url: 'https://sso.example.com/auth/realms/otterscale/protocol/openid-connect/token',
				method: 'POST',
				token: null
			},
			{ url: `${ADMIN}/groups`, method: 'GET', token: 'Bearer own-token' }
		]);
	});

	it('keeps a name inside its own path segment', async () => {
		fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
		await asSignedInUser(session).delete(['clients', 'id', 'roles', 'a/../b?c#d%2e']);
		expect(calls()[0].url).toBe(`${ADMIN}/clients/id/roles/a%2F..%2Fb%3Fc%23d%252e`);
	});

	it.each(['', '.', '..'])('never sends the segment %j', async (segment) => {
		await expect(
			asSignedInUser(session).delete(['clients', 'id', 'roles', segment])
		).rejects.toThrow('Not a path segment');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('reports the status of a refusal', async () => {
		fetchMock.mockResolvedValue(new Response('no', { status: 403, statusText: 'Forbidden' }));
		const refusal = asSignedInUser(session).get(['groups']);
		await expect(refusal).rejects.toBeInstanceOf(KeycloakError);
		await expect(refusal).rejects.toMatchObject({ status: 403, caller: 'signed-in-user' });
	});

	it('says whom Keycloak refused, and leaves the request to the log', async () => {
		fetchMock.mockImplementation(async (url) =>
			String(url).endsWith('/token')
				? Response.json({ access_token: 'own-token' })
				: new Response('no', { status: 403, statusText: 'Forbidden' })
		);
		const own = "Keycloak answered 403 Forbidden to the dashboard's own service account";
		const cause = 'GET /groups/1: no';
		const refusal = (await asServiceAccount()).get(['groups', '1']);
		await expect(refusal).rejects.toMatchObject({ message: own, cause });
		expect(console.error).toHaveBeenLastCalledWith(own, cause);
		await expect(asSignedInUser(session).get(['groups'])).rejects.toThrow('to the signed-in user');
	});

	it('says that it was Keycloak it could not reach, and why', async () => {
		const cause = new TypeError('fetch failed');
		fetchMock.mockRejectedValue(cause);
		const unreachable = { message: 'Could not reach Keycloak', cause };
		await expect(asServiceAccount()).rejects.toMatchObject(unreachable);
		await expect(asSignedInUser(session).get(['groups'])).rejects.toMatchObject(unreachable);
	});
});
