import { describe, expect, it, vi } from 'vitest';

import { checkClusterAdmin, reviewAccess } from './access-review';

type Step = () => Response | Error;

/** A fetch that answers with each step in turn; the last one repeats. */
function fakeFetch(...steps: Step[]) {
	let call = 0;
	return vi.fn(async () => {
		const answer = steps[Math.min(call++, steps.length - 1)]();
		if (answer instanceof Error) throw answer;
		return answer;
	}) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

const allowed =
	(value: boolean): Step =>
	() =>
		new Response(JSON.stringify({ object: { status: { allowed: value } } }), { status: 200 });
const status =
	(code: number): Step =>
	() =>
		new Response('', { status: code });

const ATTRIBUTES = { verb: 'get', group: 'apps', resource: 'deployments' };
const review = (f: typeof fetch) => reviewAccess(f, 'c1', ATTRIBUTES, 'deployment access');

/** The review manifest of a call. */
function manifestOf(f: ReturnType<typeof fakeFetch>) {
	const [, init] = f.mock.calls[0] as [string, RequestInit];
	return JSON.parse(atob(JSON.parse(init.body as string).manifest));
}

describe('reviewAccess', () => {
	it('asks the cluster as the signed-in user, not about a user it names', async () => {
		const f = fakeFetch(allowed(true));
		await expect(review(f)).resolves.toBe('allowed');

		const [url, init] = f.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('/otterscale.resource.v1.ResourceService/Create');
		expect(JSON.parse(init.body as string)).toMatchObject({
			cluster: 'c1',
			group: 'authorization.k8s.io',
			version: 'v1',
			resource: 'selfsubjectaccessreviews'
		});
		expect(manifestOf(f)).toEqual({
			apiVersion: 'authorization.k8s.io/v1',
			kind: 'SelfSubjectAccessReview',
			spec: { resourceAttributes: ATTRIBUTES }
		});
	});

	it('takes a denial at its word: no retry, no log', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const f = fakeFetch(allowed(false));
			await expect(review(f)).resolves.toBe('denied');
			expect(f).toHaveBeenCalledTimes(1);

			const odd = fakeFetch(() => new Response('{}', { status: 200 }));
			await expect(review(odd)).resolves.toBe('denied');
			expect(odd).toHaveBeenCalledTimes(1);
			expect(log).not.toHaveBeenCalled();
		} finally {
			log.mockRestore();
		}
	});

	it('asks once more after a failure', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const f = fakeFetch(status(503), allowed(true));
			await expect(review(f)).resolves.toBe('allowed');
			expect(f).toHaveBeenCalledTimes(2);

			const thrown = fakeFetch(() => new Error('blip'), allowed(true));
			await expect(review(thrown)).resolves.toBe('allowed');
			expect(thrown).toHaveBeenCalledTimes(2);
			expect(log).not.toHaveBeenCalled();
		} finally {
			log.mockRestore();
		}
	});

	it('is unknown after two failures, and logs which check failed and why once', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const f = fakeFetch(status(503));
			await expect(review(f)).resolves.toBe('unknown');
			expect(f).toHaveBeenCalledTimes(2);
			expect(log).toHaveBeenCalledTimes(1);
			expect(String(log.mock.calls[0][0])).toContain('deployment access on c1');
			expect(log.mock.calls[0][1]).toBe('HTTP 503');

			log.mockClear();
			const down = new Error('down');
			await expect(review(fakeFetch(() => down))).resolves.toBe('unknown');
			expect(log).toHaveBeenCalledTimes(1);
			expect(log.mock.calls[0][1]).toBe(down);

			log.mockClear();
			const garbled = fakeFetch(() => new Response('not json', { status: 200 }));
			await expect(review(garbled)).resolves.toBe('unknown');
			expect(log).toHaveBeenCalledTimes(1);
		} finally {
			log.mockRestore();
		}
	});
});

describe('checkClusterAdmin', () => {
	it('asks for everything on every resource, as the user themselves', async () => {
		const f = fakeFetch(allowed(true));
		await expect(checkClusterAdmin(f, 'c1')).resolves.toBe('allowed');
		expect(manifestOf(f).spec).toEqual({
			resourceAttributes: { verb: '*', group: '*', resource: '*' }
		});
	});
});
