import { redirect } from '@sveltejs/kit';

import { resolve } from '$app/paths';
import { getLicenseStatus } from '$lib/server/mode';
import { getTimezones } from '$lib/server/timezones';

import type { LayoutServerLoad } from './$types';

const LICENSE_SETUP_ROUTE = '/(auth)/[cluster]/license';

export const load: LayoutServerLoad = async ({ fetch, params, route }) => {
	const licenseStatus = await getLicenseStatus(fetch, params.cluster);

	if (
		licenseStatus.enforced &&
		licenseStatus.state === 'missing' &&
		params.cluster &&
		route.id !== LICENSE_SETUP_ROUTE
	) {
		redirect(307, resolve(LICENSE_SETUP_ROUTE, { cluster: params.cluster }));
	}

	return {
		timezones: getTimezones(),
		licenseStatus,
		isRestricted: licenseStatus.state !== 'valid'
	};
};
