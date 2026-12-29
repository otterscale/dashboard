import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn() } }));
vi.mock('svelte-sonner', () => ({ toast }));

import { grantNamesOnce } from './grant-options';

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
