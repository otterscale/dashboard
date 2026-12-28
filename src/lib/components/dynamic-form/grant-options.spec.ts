import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn() } }));
vi.mock('svelte-sonner', () => ({ toast }));

import { clusterGroupOptions, grantNamesOnce } from './grant-options';

const server = vi.fn<typeof fetch>();
const missing = async () =>
	Response.json({ message: 'HARBOR_ADMIN_GRANT is not configured' }, { status: 502 });
const why = 'HARBOR_ADMIN_GRANT is not configured';

beforeEach(() => void vi.stubGlobal('fetch', server));
afterEach(() => {
	server.mockReset();
	toast.error.mockReset();
	vi.unstubAllGlobals();
});

describe('the groups a cluster role can be bound to', () => {
	const values = async (options: ReturnType<typeof clusterGroupOptions>, typed: string) =>
		(await options(typed)).map(({ value }) => value);

	it('are the grants under their name in a cluster, and whatever was typed', async () => {
		server.mockImplementation(async () => Response.json(['qa']));
		const options = clusterGroupOptions();
		expect(await values(options, '')).toEqual(['oidc:qa']);
		expect(await values(options, 'ops ')).toEqual(['oidc:qa', 'ops']);
		expect(await values(options, 'oidc:qa')).toEqual(['oidc:qa']);
		expect(server).toHaveBeenCalledTimes(1);
	});

	it('can still be typed while the grants cannot be loaded', async () => {
		server.mockImplementation(missing);
		const options = clusterGroupOptions();
		expect(await values(options, 'ops')).toEqual(['ops']);
		await expect(options('')).rejects.toThrow(why);
	});
});

describe('grantNamesOnce', () => {
	it('says why there are no grants to choose from, and tries again', async () => {
		server.mockImplementation(missing);
		const names = grantNamesOnce();
		await expect(names()).rejects.toThrow(why);
		expect(toast.error.mock.calls[0][0]).toContain(why);

		server.mockImplementation(async () => Response.json(['qa']));
		expect(await names()).toEqual(['qa']);
	});
});
