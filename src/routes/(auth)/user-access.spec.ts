import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_CLIENT_ID: 'dashboard',
	NODE_EXTRA_CA_CERTS: undefined
}));
vi.mock('$lib/server/redis', () => ({ redis: {} }));
vi.mock('$lib/server/keycloak', () => ({ keycloak: {} }));

import type { Session } from '$lib/server/session';

import { GET } from '../rest/user-access/+server';
import { load as universalLoad } from './+layout';
import { load as serverLoad } from './+layout.server';

const NOW = new Date('2026-12-28T08:00:00Z');

function signedIn(roles: string[]): Session {
	const claims = { resource_access: { dashboard: { roles } } };
	return {
		user: { sub: 'u1', username: 'amy', name: 'Amy', email: '', picture: '' },
		tokenSet: {
			accessToken: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`,
			accessTokenExpiresAt: new Date(NOW.getTime() + 300_000)
		}
	} as Session;
}

const allowed = (value: boolean) => async () =>
	Response.json({ object: { status: { allowed: value } } });
const down = async () => new Response(null, { status: 503 });

/** What the pages get when they are loaded, and what the load says it depends on. */
async function open(session: Session | null, api: () => Promise<Response>, cluster?: string) {
	const event = { locals: { session }, params: { cluster }, fetch: vi.fn(api) };
	const data = await serverLoad(event as unknown as Parameters<typeof serverLoad>[0]);
	const depends = vi.fn();
	const page = universalLoad({ data, depends } as unknown as Parameters<typeof universalLoad>[0]);
	return { page: (await page)!, depends, fetch: event.fetch };
}

async function refresh(session: Session | null, api: () => Promise<Response>, cluster = '') {
	const url = new URL(`https://dash.example.com/rest/user-access?cluster=${cluster}`);
	const event = { locals: { session }, url, fetch: vi.fn(api) };
	const response = await GET(event as unknown as Parameters<typeof GET>[0]);
	return { access: await response.json(), fetch: event.fetch };
}

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('the access of the signed-in user', () => {
	it('comes from the token and the cluster when a page is loaded', async () => {
		const { page, depends } = await open(signedIn(['admin', 'qa']), allowed(true), 'c1');
		expect(page).toMatchObject({
			user: { sub: 'u1', grants: ['admin', 'qa'] },
			isClusterAdmin: true,
			canViewClusterMetrics: true
		});
		expect(depends).toHaveBeenCalledWith('app:user-access');

		const member = await open(signedIn([]), allowed(false), 'c1');
		expect(member.page).toMatchObject({ isClusterAdmin: false, canViewClusterMetrics: false });
	});

	it('is not that of an administrator while the check fails, and says so', async () => {
		const { page } = await open(signedIn([]), down, 'c1');
		expect(page).toMatchObject({
			isClusterAdmin: false,
			clusterAdmin: 'unknown',
			canViewClusterMetrics: false,
			clusterMetricsAccess: 'unknown'
		});
	});

	it('asks no cluster outside of one', async () => {
		const { page, fetch } = await open(signedIn(['admin']), allowed(true));
		expect(page).toMatchObject({ isClusterAdmin: false, clusterAdmin: 'denied' });
		expect(fetch).not.toHaveBeenCalled();
	});

	it('is refreshed with the same questions, for as long as the token stays current', async () => {
		const { access, fetch } = await refresh(signedIn(['qa']), allowed(true), 'c1');
		expect(access).toEqual({
			user: { sub: 'u1', username: 'amy', name: 'Amy', email: '', picture: '', grants: ['qa'] },
			clusterAdmin: 'allowed',
			clusterMetricsAccess: 'allowed',
			currentForMs: 240_000
		});
		expect(fetch).toHaveBeenCalledTimes(2);

		const elsewhere = await refresh(signedIn(['qa']), allowed(true));
		expect(elsewhere.access.clusterAdmin).toBe('denied');
		expect(elsewhere.fetch).not.toHaveBeenCalled();
	});

	it('is for signed-in users only', async () => {
		await expect(open(null, allowed(true), 'c1')).rejects.toMatchObject({ location: '/' });
		await expect(refresh(null, allowed(true), 'c1')).rejects.toMatchObject({ status: 401 });
	});
});
