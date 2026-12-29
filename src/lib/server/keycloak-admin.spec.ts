import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_REALM_URL: 'https://sso.example.com/auth/realms/otterscale',
	KEYCLOAK_CLIENT_ID: 'dashboard',
	KEYCLOAK_CLIENT_SECRET: 'secret'
}));

import { asServiceAccount, KeycloakError } from './keycloak-admin';

const ADMIN = 'https://sso.example.com/auth/admin/realms/otterscale';
const fetchMock = vi.fn<typeof fetch>();

function keycloakAnswers(answer: () => Response) {
	fetchMock.mockImplementation(async (url) =>
		String(url).endsWith('/token') ? Response.json({ access_token: 'own-token' }) : answer()
	);
}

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
		method: init?.method ?? 'GET',
		token: new Headers(init?.headers).get('Authorization')
	}));

describe('the Keycloak Admin API', () => {
	it("is read with the token of the dashboard's own service account", async () => {
		keycloakAnswers(() => Response.json([]));
		await (await asServiceAccount()).get(['groups'], { max: 5 });
		expect(calls()).toEqual([
			{
				url: 'https://sso.example.com/auth/realms/otterscale/protocol/openid-connect/token',
				method: 'POST',
				token: null
			},
			{ url: `${ADMIN}/groups?max=5`, method: 'GET', token: 'Bearer own-token' }
		]);
	});

	it('keeps an id inside its own path segment', async () => {
		keycloakAnswers(() => Response.json({}));
		await (await asServiceAccount()).get(['users', 'a/../b?c#d%2e']);
		expect(calls()[1].url).toBe(`${ADMIN}/users/a%2F..%2Fb%3Fc%23d%252e`);
	});

	it.each(['', '.', '..'])('never sends the segment %j', async (segment) => {
		keycloakAnswers(() => Response.json({}));
		const keycloak = await asServiceAccount();
		await expect(keycloak.get(['users', segment])).rejects.toThrow('Not a path segment');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('says why it was refused, and leaves the request to the log', async () => {
		keycloakAnswers(() => new Response('no', { status: 403, statusText: 'Forbidden' }));
		const message = "Keycloak answered 403 Forbidden to the dashboard's own service account";
		const cause = 'GET /groups/1: no';
		const refusal = (await asServiceAccount()).get(['groups', '1']);
		await expect(refusal).rejects.toBeInstanceOf(KeycloakError);
		await expect(refusal).rejects.toMatchObject({ status: 403, message, cause });
		expect(console.error).toHaveBeenLastCalledWith(message, cause);
	});

	it('says that it was Keycloak it could not reach, and why', async () => {
		const cause = new TypeError('fetch failed');
		fetchMock.mockRejectedValue(cause);
		await expect(asServiceAccount()).rejects.toMatchObject({
			message: 'Could not reach Keycloak',
			cause
		});
	});
});
