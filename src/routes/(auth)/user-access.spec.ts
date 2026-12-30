import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_CLIENT_ID: 'dashboard',
	NODE_EXTRA_CA_CERTS: undefined
}));
vi.mock('$lib/server/redis', () => ({ redis: {} }));
vi.mock('$lib/server/keycloak', () => ({ keycloak: {} }));

import type { SelfSubjectRulesReviewStatus } from '$lib/server/rules-review';
import type { Session } from '$lib/server/session';
import { refreshAccess } from '$lib/user-access';

import { GET } from '../rest/user-access/+server';
import { load as workspaceLoad } from './[cluster]/[workspace]/+layout';
import { load as workspaceServerLoad } from './[cluster]/[workspace]/+layout.server';
import { load as universalLoad } from './+layout';
import { load as serverLoad } from './+layout.server';

const NOW = new Date('2026-12-28T08:00:00Z');

const QA = 'a92526b3-f13c-4e04-b03d-84ec57b6fe7d';
const DEV = '15c38de9-b223-4e78-9612-5865f6060e2f';

function signedIn(roles: string[], groups: string[] = []): Session {
	const claims = { resource_access: { dashboard: { roles } }, groups: [...groups, ...roles] };
	return {
		user: { sub: 'u1', username: 'amy', name: 'Amy', email: '', picture: '' },
		tokenSet: {
			accessToken: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`,
			accessTokenExpiresAt: new Date(NOW.getTime() + 300_000)
		}
	} as Session;
}

type Api = (path: string, init: RequestInit) => Promise<Response>;

const allowed = (value: boolean) => async () =>
	Response.json({ object: { status: { allowed: value } } });
const down = async () => new Response(null, { status: 503 });

const asked = (init: RequestInit) => {
	const { cluster, resource, name, manifest } = JSON.parse(init.body as string);
	return { cluster, resource, name, spec: manifest && JSON.parse(atob(manifest)).spec };
};

/** An API where the user may only do what was asked about this resource, and only on c1. */
const allowedOnly = (resource: string) => async (_: string, init: RequestInit) => {
	const { cluster, spec } = asked(init);
	return allowed(cluster === 'c1' && spec.resourceAttributes.resource === resource)();
};

/** What the pages get when they are loaded, and what the load says it depends on. */
async function open(session: Session | null, api: Api, cluster?: string) {
	const event = { locals: { session }, params: { cluster }, fetch: vi.fn(api) };
	const data = await serverLoad(event as unknown as Parameters<typeof serverLoad>[0]);
	const depends = vi.fn();
	const again = async () =>
		(await universalLoad({ data, depends } as unknown as Parameters<typeof universalLoad>[0]))!;
	return { page: await again(), again, depends, fetch: event.fetch };
}

async function refresh(session: Session | null, api: Api, query: Record<string, string> = {}) {
	const url = new URL('https://dash.example.com/rest/user-access');
	url.search = new URLSearchParams(query).toString();
	const event = { locals: { session }, url, fetch: vi.fn(api) };
	const response = await GET(event as unknown as Parameters<typeof GET>[0]);
	return { access: await response.json(), fetch: event.fetch };
}

/** The browser asks the endpoint, once a newer token is due. */
function browserAsks(session: Session, api: Api) {
	vi.advanceTimersByTime(240_000);
	vi.stubGlobal('fetch', async (path: string) => {
		const { searchParams } = new URL(path, 'https://dash.example.com');
		return Response.json((await refresh(session, api, Object.fromEntries(searchParams))).access);
	});
}

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('the access of the signed-in user', () => {
	it('comes from the token and the cluster when a page is loaded', async () => {
		const { page, depends } = await open(signedIn(['admin'], [QA]), allowed(true), 'c1');
		expect(page).toMatchObject({
			user: { sub: 'u1', roles: ['admin'], groups: [QA] },
			isClusterAdmin: true,
			canViewClusterMetrics: true
		});
		expect(depends).toHaveBeenCalledWith('app:user-access');

		const member = await open(signedIn([]), allowed(false), 'c1');
		expect(member.page).toMatchObject({ isClusterAdmin: false, canViewClusterMetrics: false });
	});

	it.each([
		['prometheuses', { clusterAdmin: 'denied', clusterMetricsAccess: 'allowed' }],
		['*', { clusterAdmin: 'allowed', clusterMetricsAccess: 'denied' }]
	])('is one answer for each check when only %s is allowed', async (resource, expected) => {
		const api = allowedOnly(resource);
		expect((await open(signedIn([]), api, 'c1')).page).toMatchObject(expected);
		expect((await refresh(signedIn([]), api, { cluster: 'c1' })).access).toMatchObject(expected);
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
		const { access, fetch } = await refresh(signedIn(['admin'], [QA]), allowed(true), {
			cluster: 'c1'
		});
		expect(access).toEqual({
			user: {
				sub: 'u1',
				username: 'amy',
				name: 'Amy',
				email: '',
				picture: '',
				roles: ['admin'],
				groups: [QA]
			},
			clusterAdmin: 'allowed',
			clusterMetricsAccess: 'allowed',
			currentForMs: 240_000
		});
		expect(fetch).toHaveBeenCalledTimes(2);

		const elsewhere = await refresh(signedIn([]), allowed(true));
		expect(elsewhere.access.clusterAdmin).toBe('denied');
		expect(elsewhere.fetch).not.toHaveBeenCalled();
	});

	it('is for signed-in users only', async () => {
		await expect(open(null, allowed(true), 'c1')).rejects.toMatchObject({ location: '/' });
		await expect(refresh(null, allowed(true), { cluster: 'c1' })).rejects.toMatchObject({
			status: 401
		});
	});

	it('changes on the open page after a refresh', async () => {
		const { page, again } = await open(signedIn(['admin'], [QA]), allowed(true), 'c1');
		browserAsks(signedIn([], [DEV]), allowed(false));
		await refreshAccess(page.loadedAccess, 'c1');
		expect(await again()).toMatchObject({
			user: { roles: [], groups: [DEV] },
			isClusterAdmin: false,
			canViewClusterMetrics: false
		});
	});
});

describe('the rules of the open workspace', () => {
	const rules = (...verbs: string[]): SelfSubjectRulesReviewStatus => ({
		resourceRules: [{ verbs, apiGroups: [''], resources: ['pods'] }],
		incomplete: false
	});
	const reviews: string[] = [];
	const cluster =
		(status: object | null, { namespace = 'ns-ml' } = {}): Api =>
		async (path, init) => {
			const { cluster, resource, name, spec } = asked(init);
			if (path.endsWith('/Get')) {
				const found = cluster === 'c1' && resource === 'workspaces' && name === 'ml';
				return found ? Response.json({ object: { spec: { namespace } } }) : down();
			}
			if (resource !== 'selfsubjectrulesreviews') return allowed(true)();
			reviews.push(`${cluster}/${spec.namespace}`);
			return status ? Response.json({ object: { status } }) : down();
		};

	async function openWorkspace(api: Api) {
		const event = {
			params: { cluster: 'c1', workspace: 'ml' },
			fetch: vi.fn(api),
			depends: vi.fn()
		};
		type Event = Parameters<typeof workspaceServerLoad>[0];
		const data = await workspaceServerLoad(event as unknown as Event);
		const depends = vi.fn();
		const again = async () =>
			(await workspaceLoad({ data, depends } as unknown as Parameters<typeof workspaceLoad>[0]))!;
		return { page: await again(), again, depends, serverDepends: event.depends };
	}

	beforeEach(() => {
		reviews.length = 0;
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});

	it('are loaded with its namespace, and never by a request of invalidate()', async () => {
		const { page, depends, serverDepends } = await openWorkspace(cluster(rules('get')));
		expect(page).toMatchObject({
			namespace: 'ns-ml',
			selfsubjectrulesreviewStatus: rules('get')
		});
		expect(depends).toHaveBeenCalledWith('app:user-access');
		expect(serverDepends).not.toHaveBeenCalled();
	});

	it('change after a refresh, which asks about the namespace that is known', async () => {
		const { page: access } = await open(signedIn([], [QA]), allowed(true), 'c1');
		const { page, again } = await openWorkspace(cluster(rules('get')));

		browserAsks(signedIn([], [QA]), cluster(rules('get', 'list'), { namespace: 'not read again' }));
		await refreshAccess(access.loadedAccess, 'c1', page.loadedWorkspace);
		expect(await again()).toMatchObject({
			namespace: 'ns-ml',
			selfsubjectrulesreviewStatus: rules('get', 'list')
		});
		expect(reviews).toEqual(['c1/ns-ml', 'c1/ns-ml']);
	});

	it.each([
		['cannot be read', null],
		['come back without a status', {}]
	])('stay what they were when they %s', async (_, status) => {
		const { page: access } = await open(signedIn([], [QA]), allowed(true), 'c1');
		const { page, again } = await openWorkspace(cluster(rules('get')));

		browserAsks(signedIn([], [DEV]), cluster(status));
		const newer = await refreshAccess(access.loadedAccess, 'c1', page.loadedWorkspace);
		expect(newer.user.groups).toEqual([DEV]);
		expect((await again()).selfsubjectrulesreviewStatus).toEqual(rules('get'));
	});

	it('are unknown, not empty, when they cannot be read with the page', async () => {
		const { page } = await openWorkspace(cluster(null));
		expect(page).toMatchObject({
			namespace: 'ns-ml',
			selfsubjectrulesreviewStatus: { resourceRules: [], incomplete: true }
		});
	});

	it.each([
		[{ ...rules('get'), incomplete: true }, true],
		[{ ...rules('get'), evaluationError: 'role not found' }, true],
		[rules('get'), false]
	])('are incomplete when the cluster says so: %j', async (status, incomplete) => {
		const { page } = await openWorkspace(cluster(status));
		expect(page.selfsubjectrulesreviewStatus).toMatchObject({ incomplete });
	});

	it('are only asked for in a workspace', async () => {
		const { access } = await refresh(signedIn([]), cluster(rules('get')), { cluster: 'c1' });
		expect(access).not.toHaveProperty('rules');
		expect(reviews).toEqual([]);
	});
});
