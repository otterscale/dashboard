import { isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LicenseStatus } from '$lib/server/mode';

// The license state the two loads see; each scenario below moves it the way
// the cluster would (upload -> operator verdict, delete -> gone).
const { getLicenseStatus } = vi.hoisted(() => ({
	getLicenseStatus: vi.fn<() => Promise<LicenseStatus>>()
}));
vi.mock('$lib/server/mode', () => ({ getLicenseStatus }));
vi.mock('$lib/server/timezones', () => ({ getTimezones: () => [] }));
vi.mock('$app/paths', () => ({
	resolve: (route: string, params: Record<string, string> = {}) =>
		route
			.replace('/(auth)', '')
			.replace(/\[(\w+)\]/g, (_, key: string) => params[key] ?? `[${key}]`)
}));

import { load as rootLoad } from '../../../+layout.server';
import { load as setupLoad } from './+page.server';

const CLUSTER = 'c1';
const WORKSPACE = 'ws1';
const SETUP = `/${CLUSTER}/license`;
const LIST = `/${CLUSTER}/${WORKSPACE}/license`;

const user = { sub: 'admin-sub', grants: ['ml-dev'] };

const workspace = (name: string, groups: { subject: string; role: string }[]) => ({
	object: { metadata: { name }, spec: { members: [{ subject: 'someone', role: 'admin' }], groups } }
});

/** The API lists every workspace; WORKSPACE is the one the user reaches, through a grant. */
const apiFetch = vi.fn(async () =>
	Response.json({
		items: [workspace('other', []), workspace(WORKSPACE, [{ subject: 'ml-dev', role: 'edit' }])]
	})
) as unknown as typeof globalThis.fetch;

/** Runs a load and returns where it redirects, or null when it returns data. */
async function redirectOf(run: () => unknown): Promise<string | null> {
	try {
		await run();
		return null;
	} catch (e) {
		if (isRedirect(e)) return e.location;
		throw e;
	}
}

type RootLoadArgs = Parameters<typeof rootLoad>[0];
type SetupLoadArgs = Parameters<typeof setupLoad>[0];

/** The root layout load for a page of the cluster; returns its data or where it redirects. */
async function visit(routeId: string) {
	let data: Awaited<ReturnType<typeof rootLoad>> | undefined;
	const redirect = await redirectOf(async () => {
		data = await rootLoad({
			fetch: apiFetch,
			params: { cluster: CLUSTER, workspace: WORKSPACE },
			route: { id: routeId }
		} as unknown as RootLoadArgs);
	});
	return { redirect, data };
}

/** The setup page's own load, after the root layout's. */
async function visitSetup() {
	const { data } = await visit('/(auth)/[cluster]/license');
	return redirectOf(() =>
		setupLoad({
			parent: async () => ({ ...data, user }),
			params: { cluster: CLUSTER },
			fetch: apiFetch
		} as unknown as SetupLoadArgs)
	);
}

const state = (s: LicenseStatus['state']) =>
	getLicenseStatus.mockResolvedValue({ state: s, enforced: true });

describe('license flow', () => {
	beforeEach(() => {
		getLicenseStatus.mockReset();
	});

	it('no license + upload an expired one: on to the list, features locked', async () => {
		state('missing');
		expect((await visit('/(auth)/[cluster]/[workspace]/dashboard/overview')).redirect).toBe(SETUP);
		// The setup page itself stays put while nothing is installed.
		expect(await visitSetup()).toBeNull();

		state('invalid'); // uploaded, operator says Expired
		expect(await visitSetup()).toBe(LIST);
		const { redirect, data } = await visit('/(auth)/[cluster]/[workspace]/license');
		expect(redirect).toBeNull();
		expect(data?.isRestricted).toBe(true);
	});

	it('no license + upload a valid one: on to the list, everything open', async () => {
		state('missing');
		expect((await visit('/(auth)/[cluster]/[workspace]/dashboard/overview')).redirect).toBe(SETUP);

		state('valid'); // uploaded, operator says Active
		expect(await visitSetup()).toBe(LIST);
		const { redirect, data } = await visit('/(auth)/[cluster]/[workspace]/license');
		expect(redirect).toBeNull();
		expect(data?.isRestricted).toBe(false);
	});

	it('expired license deleted: forced back to the setup page', async () => {
		state('invalid');
		expect((await visit('/(auth)/[cluster]/[workspace]/license')).data?.isRestricted).toBe(true);

		state('missing'); // deleted (or deletion pending)
		expect((await visit('/(auth)/[cluster]/[workspace]/license')).redirect).toBe(SETUP);
		expect((await visit('/(auth)/[cluster]/[workspace]/dashboard/overview')).redirect).toBe(SETUP);
	});

	it('expired license replaced by a valid one: features open, no redirect', async () => {
		state('invalid');
		expect((await visit('/(auth)/[cluster]/[workspace]/license')).data?.isRestricted).toBe(true);

		state('valid'); // replaced, operator says Active
		const { redirect, data } = await visit('/(auth)/[cluster]/[workspace]/license');
		expect(redirect).toBeNull();
		expect(data?.isRestricted).toBe(false);
	});

	it('valid license deleted: forced back to the setup page', async () => {
		state('valid');
		expect((await visit('/(auth)/[cluster]/[workspace]/dashboard/overview')).redirect).toBeNull();

		state('missing');
		expect((await visit('/(auth)/[cluster]/[workspace]/dashboard/overview')).redirect).toBe(SETUP);
		expect((await visit('/(auth)/[cluster]/[workspace]/license')).redirect).toBe(SETUP);
	});

	it('a valid license sends a direct visit to the setup page on to the list', async () => {
		state('valid');
		expect(await visitSetup()).toBe(LIST);
	});

	it('pages without a cluster are never redirected', async () => {
		state('missing');
		const redirect = await redirectOf(() =>
			rootLoad({
				fetch: apiFetch,
				params: {},
				route: { id: '/(auth)/console' }
			} as unknown as RootLoadArgs)
		);
		expect(redirect).toBeNull();
	});

	it('where the license is not enforced nothing redirects and the setup page moves on', async () => {
		getLicenseStatus.mockResolvedValue({ state: 'invalid', enforced: false });
		const { redirect, data } = await visit('/(auth)/[cluster]/[workspace]/dashboard/overview');
		expect(redirect).toBeNull();
		expect(data?.isRestricted).toBe(true);
		expect(await visitSetup()).toBe(LIST);
	});
});
