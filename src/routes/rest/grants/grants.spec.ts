import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	KEYCLOAK_REALM_URL: 'https://sso.example.com/realms/otterscale',
	KEYCLOAK_CLIENT_ID: 'dashboard',
	KEYCLOAK_CLIENT_SECRET: 'secret',
	HARBOR_ADMIN_GRANT: 'registry_admin',
	GROUP_REMOVAL_DAYS: '30'
}));

import type { ClusterUse } from '$lib/grants';
import type { Session } from '$lib/server/session';

import { GET as listNames } from '../grant-names/+server';
import { GET as listGroups } from '../groups/+server';
import { DELETE, GET as getUses, PATCH } from './[name]/+server';
import { GET, POST } from './+server';

const GROUP = '0b80f151-8dd4-4440-8b3f-f28786e3da4b';
const OTHER_GROUP = 'd5ff522d-00d3-47fe-b9b8-2201a8eeccbb';

let grants: Map<string, Set<string>>;
let madeAgain: Set<string>;
let refusals: Record<string, number | (() => number | null)>;
let writes: string[];
let keycloakCalls: number;

/** What a cluster has, by resource. A text is the code it refuses with: a resource, or everything. */
let clusters: Record<string, Record<string, object[] | string> | string>;
let linksFail: boolean;

async function keycloak(input: string, init: RequestInit = {}): Promise<Response> {
	keycloakCalls += 1;
	const url = new URL(input);
	const method = init.method ?? 'GET';
	if (url.pathname.endsWith('/token')) return Response.json({ access_token: 'own-token' });

	const path = url.pathname.replace('/admin/realms/otterscale', '');
	const headers = new Headers(init.headers);
	const own = headers.get('Authorization') === 'Bearer own-token';
	const refusal = refusals[`${method} ${path}`] ?? (own ? null : refusals['*']);
	const refused = typeof refusal === 'function' ? refusal() : refusal;
	if (refused) return new Response(null, { status: refused });
	if (path === '/clients') {
		return own
			? Response.json([{ id: 'uuid', clientId: 'dashboard' }])
			: new Response(null, { status: 403 });
	}
	if (own && !(method === 'GET' && path === '/clients/uuid/roles')) {
		return new Response(null, { status: 403 });
	}

	const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
	if (body && headers.get('Content-Type') !== 'application/json') {
		return new Response(null, { status: 415 });
	}
	if (method !== 'GET') writes.push(`${method} ${path}`);
	const role = (name: string) => ({ id: `${madeAgain.has(name) ? 'new-id' : 'id'}-${name}`, name });
	const [, name, groupsOf] =
		path.match(/^\/clients\/uuid\/roles\/([^/]+)(\/groups)?$/)?.map(decodeURIComponent) ?? [];
	const mapping = path.match(/^\/groups\/([^/]+)\/role-mappings\/clients\/uuid$/)?.[1];

	if (path === '/clients/uuid/roles' && method === 'GET') {
		return Response.json([...grants.keys()].map(role));
	}
	if (path === '/clients/uuid/roles') {
		grants.set(body.name, new Set());
		return new Response(null, { status: 201 });
	}
	if (mapping) {
		const groups = grants.get(body[0].name);
		if (!groups || body[0].id !== role(body[0].name).id) return new Response(null, { status: 404 });
		if (method === 'POST') groups.add(mapping);
		else groups.delete(mapping);
		return new Response(null, { status: 204 });
	}
	if (name && grants.has(name)) {
		if (groupsOf !== 'undefined') {
			return Response.json([...grants.get(name)!].map((id) => ({ id, name: id, path: `/${id}` })));
		}
		if (method === 'DELETE') grants.delete(name);
		return method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(role(name));
	}
	return new Response(null, { status: 404 });
}

const api = vi.fn(async (path: string, init: RequestInit) => {
	if (path.endsWith('/ListLinks')) {
		return linksFail
			? Response.json({ code: 'unavailable', message: 'no server' }, { status: 503 })
			: Response.json({ links: Object.keys(clusters).map((cluster) => ({ cluster })) });
	}
	const { cluster, resource } = JSON.parse(init.body as string);
	const content = clusters[cluster];
	const items = typeof content === 'string' ? content : (content[resource] ?? []);
	if (typeof items === 'string') {
		return Response.json({ code: items, message: `${cluster}: ${items}` }, { status: 403 });
	}
	return Response.json({ items: items.map((object) => ({ object })) });
});

function sessionWith(roles: string[]): Session {
	const claims = { sub: 'someone', resource_access: { dashboard: { roles } } };
	const accessToken = `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
	return { user: { sub: 'someone' }, tokenSet: { accessToken } } as unknown as Session;
}
const platformAdmin = sessionWith(['admin']);

async function send(
	handler: unknown,
	{
		name = '',
		body,
		session = platformAdmin as Session | null
	}: {
		name?: string;
		body?: unknown;
		session?: Session | null;
	} = {}
) {
	const response = await (handler as (event: object) => Promise<Response>)({
		locals: { session },
		params: { name },
		url: new URL('https://dash.example.com/rest/groups'),
		request: new Request('https://dash.example.com', {
			method: 'POST',
			body: typeof body === 'string' ? body : JSON.stringify(body ?? {})
		}),
		fetch: api
	});
	return { status: response.status, body: response.status === 204 ? null : await response.json() };
}

const unchecked = (reason: string, ...resources: string[]) =>
	resources.map((resource) => ({ resource, reason }));
const everything = ['workspaces', 'clusterrolebindings', 'rolebindings'];

const workspaceWith = (name: string, grant: string) => ({
	metadata: { name },
	spec: { members: [], groups: [{ subject: grant, role: 'edit' }] }
});

beforeEach(() => {
	grants = new Map([
		['admin', new Set()],
		['registry_admin', new Set()],
		['qa', new Set([GROUP])]
	]);
	madeAgain = new Set();
	refusals = {};
	writes = [];
	keycloakCalls = 0;
	clusters = { one: {}, two: {} };
	linksFail = false;
	vi.stubGlobal('fetch', keycloak);
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	api.mockClear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('who may ask', () => {
	const routes = { GET, POST, getUses, PATCH, DELETE, listGroups };

	it.each(Object.entries(routes))('%s refuses anyone but a platform admin', async (_, handler) => {
		const request = { name: 'qa', body: { name: 'new', groups: [], confirmed: [] } };
		const member = sessionWith(['qa', 'registry_admin']);
		expect(await send(handler, { ...request, session: member })).toEqual({
			status: 403,
			body: { code: 'not_platform_admin' }
		});
		expect(await send(handler, { ...request, session: null })).toEqual({
			status: 401,
			body: { code: 'signed_out' }
		});
		expect(keycloakCalls).toBe(0);
		expect(api).not.toHaveBeenCalled();
	});

	it('lists the names alone, for anyone signed in', async () => {
		const member = sessionWith(['qa']);
		expect(await send(listNames, { session: member })).toEqual({ status: 200, body: ['qa'] });

		keycloakCalls = 0;
		const signedOut = { status: 401, body: { code: 'signed_out' } };
		expect(await send(listNames, { session: null })).toEqual(signedOut);
		expect(keycloakCalls).toBe(0);
	});

	it('tells someone Keycloak no longer takes for signed in', async () => {
		refusals['*'] = 401;
		expect(await send(GET)).toEqual({ status: 401, body: { code: 'signed_out' } });
	});

	it('does not take a refusal of the service account for one of the user', async () => {
		refusals['GET /clients'] = 403;
		const { status, body } = await send(GET);
		expect([status, body.code]).toEqual([502, 'failed']);
		expect(body.message).toContain("the dashboard's own service account");
	});

	it('tells a platform admin whose role was taken away, instead of an empty list', async () => {
		refusals['*'] = 403;
		expect(await send(GET)).toEqual({ status: 403, body: { code: 'revoked' } });
		expect(await send(POST, { body: { name: 'new', groups: [] } })).toEqual({
			status: 403,
			body: { code: 'revoked' }
		});
	});
});

describe('names', () => {
	it.each([
		['admin', 'reserved'],
		['registry_admin', 'reserved'],
		['..', 'dots'],
		['.', 'dots'],
		['a/b', 'characters'],
		['a\\b', 'characters'],
		['a\nb', 'characters'],
		['oidc:qa', 'prefix'],
		[' qa', 'blank_ends'],
		['', 'empty'],
		['a'.repeat(256), 'too_long']
	])('%j is refused by every route that takes one', async (name, problem) => {
		const refusal = { status: 400, body: { code: 'name', problem } };
		expect(await send(POST, { body: { name, groups: [GROUP], confirmed: [] } })).toEqual(refusal);
		expect(await send(PATCH, { name, body: { add: [GROUP], remove: [] } })).toEqual(refusal);
		expect(await send(DELETE, { name, body: { confirmed: [] } })).toEqual(refusal);
		expect(await send(getUses, { name })).toEqual(refusal);
		expect(writes).toEqual([]);
	});

	it('are not taken twice', async () => {
		const duplicate = { status: 409, body: { code: 'duplicate' } };
		expect(await send(POST, { body: { name: 'qa', groups: [] } })).toEqual(duplicate);

		refusals['POST /clients/uuid/roles'] = 409;
		expect(await send(POST, { body: { name: 'at-once', groups: [GROUP] } })).toEqual(duplicate);
		expect(writes).toEqual([]);
	});
});

describe('the list', () => {
	it('has every grant but the admin ones, with its groups', async () => {
		grants.set('a/b', new Set());
		expect((await send(GET)).body).toEqual({
			grants: [{ name: 'qa', groups: [{ id: GROUP, name: GROUP }] }],
			unusable: ['a/b'],
			reserved: ['admin', 'registry_admin']
		});
	});
});

describe('creating', () => {
	it('makes the grant and gives it to the groups', async () => {
		const answer = await send(POST, { body: { name: 'dev', groups: [GROUP, OTHER_GROUP] } });
		expect(answer).toEqual({ status: 201, body: { failed: [] } });
		expect(grants.get('dev')).toEqual(new Set([GROUP, OTHER_GROUP]));
	});

	it('shows where the name is still used, and waits until exactly that is confirmed', async () => {
		clusters = { one: { workspaces: [workspaceWith('old', 'dev')] }, two: 'permission_denied' };
		const body = { name: 'dev', groups: [GROUP] };
		const uses: ClusterUse[] = [
			{ cluster: 'one', state: 'used', by: [{ kind: 'workspace', name: 'old' }] },
			{ cluster: 'two', state: 'unknown', unchecked: unchecked('forbidden', ...everything) }
		];
		const ask = { status: 409, body: { code: 'confirm', uses } };
		expect(await send(POST, { body })).toEqual(ask);
		expect(await send(POST, { body: { ...body, confirmed: [uses[0]] } })).toEqual(ask);
		expect(writes).toEqual([]);

		clusters.one = { workspaces: [workspaceWith('old', 'dev'), workspaceWith('newer', 'dev')] };
		expect((await send(POST, { body: { ...body, confirmed: uses } })).status).toBe(409);
		expect(writes).toEqual([]);

		clusters.one = {
			workspaces: [workspaceWith('old', 'dev')],
			clusterrolebindings: 'permission_denied'
		};
		const partly = [
			{ ...uses[0], unchecked: unchecked('forbidden', 'clusterrolebindings') },
			uses[1]
		];
		expect(await send(POST, { body: { ...body, confirmed: uses } })).toEqual({
			status: 409,
			body: { code: 'confirm', uses: partly }
		});
		expect((await send(POST, { body: { ...body, confirmed: partly } })).status).toBe(201);
	});

	it('keeps the grant when one group cannot get it, and that can be tried again', async () => {
		refusals[`POST /groups/${GROUP}/role-mappings/clients/uuid`] = 500;
		const answer = await send(POST, { body: { name: 'dev', groups: [GROUP, OTHER_GROUP] } });
		expect(answer).toMatchObject({
			status: 201,
			body: { failed: [{ id: GROUP, refusal: { code: 'failed' } }] }
		});
		expect(answer.body.failed[0].refusal.message).toMatch(/^Keycloak answered 500 to [^/]*$/);
		expect(grants.get('dev')).toEqual(new Set([OTHER_GROUP]));

		refusals = {};
		const again = await send(PATCH, { name: 'dev', body: { add: [GROUP], remove: [] } });
		expect(again).toEqual({ status: 200, body: { failed: [] } });
		expect(grants.get('dev')).toEqual(new Set([OTHER_GROUP, GROUP]));
	});

	it('says why every group is missing when the access goes away after the grant was made', async () => {
		refusals['GET /clients/uuid/roles/dev'] = () => (grants.has('dev') ? 403 : null);
		const groups = [GROUP, OTHER_GROUP];
		expect(await send(POST, { body: { name: 'dev', groups } })).toEqual({
			status: 201,
			body: { failed: groups.map((id) => ({ id, refusal: { code: 'revoked' } })) }
		});
		expect(grants.get('dev')).toEqual(new Set());
	});

	it.each([[{ name: 'dev' }], [{ name: 'dev', groups: ['../x'] }], [{ groups: [] }], ['not json']])(
		'refuses the request %j',
		async (body) => {
			expect((await send(POST, { body })).body.code).toBe('invalid');
			expect(writes).toEqual([]);
		}
	);
});

describe('changing the groups', () => {
	it('sends the difference only', async () => {
		await send(PATCH, { name: 'qa', body: { add: [OTHER_GROUP], remove: [GROUP] } });
		expect(writes).toEqual([
			`POST /groups/${OTHER_GROUP}/role-mappings/clients/uuid`,
			`DELETE /groups/${GROUP}/role-mappings/clients/uuid`
		]);
	});

	it('says what became of every group', async () => {
		refusals[`POST /groups/${OTHER_GROUP}/role-mappings/clients/uuid`] = 403;
		refusals[`DELETE /groups/${GROUP}/role-mappings/clients/uuid`] = 404;
		const body = { add: [OTHER_GROUP], remove: [GROUP] };
		expect(await send(PATCH, { name: 'qa', body })).toEqual({
			status: 200,
			body: {
				failed: [
					{ id: OTHER_GROUP, refusal: { code: 'revoked' } },
					{ id: GROUP, refusal: { code: 'group_not_found' } }
				]
			}
		});
	});

	const gone = { status: 404, body: { code: 'not_found' } };

	it('says when the grant is gone', async () => {
		const body = { add: [GROUP], remove: [] };
		expect(await send(PATCH, { name: 'gone', body })).toEqual(gone);
	});

	it.each([
		['deleted', (name: string) => void grants.delete(name)],
		['made again', (name: string) => void madeAgain.add(name)]
	])('does not blame the groups when the grant is %s meanwhile', async (_, change) => {
		for (const [group, name] of [
			[OTHER_GROUP, 'qa'],
			[GROUP, 'dev']
		]) {
			refusals[`POST /groups/${group}/role-mappings/clients/uuid`] = () => {
				change(name);
				return null;
			};
		}
		const body = { add: [OTHER_GROUP], remove: [GROUP] };
		expect(await send(PATCH, { name: 'qa', body })).toEqual(gone);
		expect(await send(POST, { body: { name: 'dev', groups: [GROUP] } })).toEqual(gone);
	});
});

describe('deleting', () => {
	const unused = (...names: string[]): ClusterUse[] =>
		names.map((cluster) => ({ cluster, state: 'unused' }));

	it('is refused while the grant is used, whatever was confirmed', async () => {
		clusters.two = { workspaces: [workspaceWith('ml', 'qa')] };
		const answer = await send(DELETE, { name: 'qa', body: { confirmed: unused('one', 'two') } });
		expect(answer).toEqual({
			status: 409,
			body: {
				code: 'in_use',
				uses: [
					{ cluster: 'one', state: 'unused' },
					{ cluster: 'two', state: 'used', by: [{ kind: 'workspace', name: 'ml' }] }
				]
			}
		});
		expect(writes).toEqual([]);
	});

	it('happens once the clusters shown are the clusters there are', async () => {
		clusters.two = 'unavailable';
		const uses = (await send(getUses, { name: 'qa' })).body.uses;
		expect(uses).toEqual([
			{ cluster: 'one', state: 'unused' },
			{ cluster: 'two', state: 'unknown', unchecked: unchecked('two: unavailable', ...everything) }
		]);

		const ask = { status: 409, body: { code: 'confirm', uses } };
		expect(await send(DELETE, { name: 'qa' })).toEqual(ask);
		expect(await send(DELETE, { name: 'qa', body: { confirmed: unused('one') } })).toEqual(ask);
		const before = { confirmed: unused('one', 'two') };
		expect(await send(DELETE, { name: 'qa', body: before })).toEqual(ask);
		expect(writes).toEqual([]);

		expect((await send(DELETE, { name: 'qa', body: { confirmed: uses } })).status).toBe(204);
		expect(grants.has('qa')).toBe(false);
	});

	it('asks for a confirmation with no cluster connected, too', async () => {
		clusters = {};
		expect((await send(DELETE, { name: 'qa' })).body).toEqual({ code: 'confirm', uses: [] });
		expect((await send(DELETE, { name: 'qa', body: { confirmed: [] } })).status).toBe(204);
	});

	it('stops when the clusters cannot be listed', async () => {
		linksFail = true;
		const answer = await send(DELETE, { name: 'qa', body: { confirmed: [] } });
		expect(answer).toEqual({ status: 502, body: { code: 'failed', message: 'no server' } });
		expect(writes).toEqual([]);
	});
});
