import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	knownAccess,
	knownRules,
	type LoadedWorkspace,
	refreshAccess,
	type RefreshedAccess
} from './user-access';

const MINUTE = 60_000;

const access = (grants: string[], more: Partial<RefreshedAccess> = {}): RefreshedAccess => ({
	user: { sub: 'u1', username: 'amy', name: 'Amy', email: '', picture: '', grants },
	clusterAdmin: 'allowed',
	clusterMetricsAccess: 'allowed',
	currentForMs: 4 * MINUTE,
	...more
});

const server = vi.fn<typeof fetch>();
const answers = (answer: RefreshedAccess) =>
	server.mockImplementation(async () => Response.json(answer));

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-28T08:00:00Z') });
	vi.stubGlobal('fetch', server);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	server.mockReset();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('refreshing the access of the signed-in user', () => {
	it('asks once a newer token is due, by the clock of the browser alone', async () => {
		const loaded = access(['admin', 'qa']);
		expect(knownAccess(loaded)).toBe(loaded);

		vi.advanceTimersByTime(4 * MINUTE - 1);
		expect(await refreshAccess(loaded, 'c 1')).toBe(loaded);
		expect(server).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1);
		answers(access(['qa'], { clusterAdmin: 'denied' }));
		const newer = await refreshAccess(loaded, 'c 1');
		expect(newer).toMatchObject({ user: { grants: ['qa'] }, clusterAdmin: 'denied' });
		expect(knownAccess(loaded)).toBe(newer);
		expect(server.mock.calls.map(([url]) => url)).toEqual([
			'/rest/user-access?cluster=c+1&namespace='
		]);

		vi.advanceTimersByTime(4 * MINUTE - 1);
		expect(await refreshAccess(loaded, 'c 1')).toBe(newer);
		expect(server).toHaveBeenCalledTimes(1);
	});

	it.each<[string, () => Promise<Response>]>([
		['the network is down', () => Promise.reject(new TypeError('Failed to fetch'))],
		['the server fails', async () => new Response('Bad Gateway', { status: 502 })],
		['a gateway answers with a page', async () => new Response('<!doctype html>')],
		['the user is signed out', async () => Response.json({ message: 'no' }, { status: 401 })]
	])('keeps everything and asks again the next time when %s', async (_, failure) => {
		const loaded = access(['qa'], { currentForMs: 0 });
		server.mockImplementation(failure);
		expect(await refreshAccess(loaded, 'c')).toBe(loaded);
		expect(knownAccess(loaded)).toBe(loaded);

		answers(access(['qa', 'dev']));
		expect((await refreshAccess(loaded, 'c')).user.grants).toEqual(['qa', 'dev']);
	});

	it('keeps the last answer of a check that failed, and asks again the next time', async () => {
		const loaded = access([], { clusterMetricsAccess: 'denied', currentForMs: 0 });
		answers(access(['qa'], { clusterAdmin: 'unknown', clusterMetricsAccess: 'unknown' }));
		expect(await refreshAccess(loaded, 'c')).toMatchObject({
			user: { grants: ['qa'] },
			clusterAdmin: 'allowed',
			clusterMetricsAccess: 'denied'
		});

		answers(access(['qa'], { clusterAdmin: 'denied', clusterMetricsAccess: 'allowed' }));
		expect(await refreshAccess(loaded, 'c')).toMatchObject({
			clusterAdmin: 'denied',
			clusterMetricsAccess: 'allowed'
		});
	});

	it('asks one thing at a time, and gives up on a server that does not answer', async () => {
		const loaded = access(['qa'], { currentForMs: 0 });
		const timeout = new AbortController();
		vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
		server.mockImplementation(
			(_, init) =>
				new Promise((_, reject) => {
					init?.signal?.addEventListener('abort', () => reject(new Error('timed out')));
				})
		);
		const waiting = refreshAccess(loaded, 'c');
		expect(await refreshAccess(loaded, 'c')).toBe(loaded);
		expect(server).toHaveBeenCalledTimes(1);

		timeout.abort();
		expect(await waiting).toBe(loaded);
		answers(access(['dev']));
		expect((await refreshAccess(loaded, 'c')).user.grants).toEqual(['dev']);
	});

	it('keeps what it learned while another page is preloaded', async () => {
		const loaded = access(['admin'], { currentForMs: 0 });
		answers(access([]));
		await refreshAccess(loaded, 'c');
		knownAccess(access(['admin']));
		expect(knownAccess(loaded).user.grants).toEqual([]);
	});
});

describe('refreshing the rules of the open workspace', () => {
	const rules = (verb: string, incomplete = false) => ({
		resourceRules: [{ verbs: [verb] }],
		incomplete
	});
	const opened = (known = rules('get')): LoadedWorkspace => ({
		namespace: 'ns 1',
		selfsubjectrulesreviewStatus: known
	});

	it('names the namespace, and is done until a newer token is due', async () => {
		const [loaded, workspace] = [access([], { currentForMs: 0 }), opened()];
		answers(access([], { rules: rules('list') }));
		await refreshAccess(loaded, 'c', workspace);
		await refreshAccess(loaded, 'c', workspace);
		expect(server.mock.calls.map(([url]) => url)).toEqual([
			'/rest/user-access?cluster=c&namespace=ns+1'
		]);
		expect(knownRules(workspace)).toEqual(rules('list'));
		expect(knownRules(opened())).toEqual(rules('get'));
	});

	it.each<[string, RefreshedAccess['rules']]>([
		['cannot be read', null],
		['are not complete any more', rules('list', true)]
	])('keeps the last ones when they %s, and asks again the next time', async (_, answer) => {
		const [loaded, workspace] = [access([], { currentForMs: 0 }), opened()];
		answers(access(['qa'], { rules: answer }));
		expect((await refreshAccess(loaded, 'c', workspace)).user.grants).toEqual(['qa']);
		expect(knownRules(workspace)).toEqual(rules('get'));

		answers(access(['qa'], { rules: rules('list') }));
		await refreshAccess(loaded, 'c', workspace);
		expect(knownRules(workspace)).toEqual(rules('list'));
	});

	it('takes incomplete ones from a cluster that never has others', async () => {
		const [loaded, workspace] = [access([], { currentForMs: 0 }), opened(rules('get', true))];
		answers(access([], { rules: rules('list', true) }));
		await refreshAccess(loaded, 'c', workspace);
		await refreshAccess(loaded, 'c', workspace);
		expect(knownRules(workspace)).toEqual(rules('list', true));
		expect(server).toHaveBeenCalledTimes(1);
	});

	it('is not waited for in a workspace whose namespace is not known', async () => {
		const loaded = access([], { currentForMs: 0 });
		const workspace = { ...opened(), namespace: '' };
		answers(access([]));
		await refreshAccess(loaded, 'c', workspace);
		await refreshAccess(loaded, 'c', workspace);
		expect(server).toHaveBeenCalledTimes(1);
	});
});
