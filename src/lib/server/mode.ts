/**
 * The cluster's license, in three tiers:
 *
 * - `missing`: no license has been installed. Where the license is enforced
 *   (`enforced`), every cluster page redirects to the full-page license setup.
 * - `invalid`: a license is installed but not in force (expired, rejected or
 *   not yet reconciled). The dashboard runs in restricted mode.
 * - `valid`: the license is in force.
 */
export type LicenseState = 'missing' | 'invalid' | 'valid';

export type LicenseStatus = {
	state: LicenseState;
	enforced: boolean;
};

// Community build: nothing is enforced, licensed features stay off.
export async function getLicenseStatus(
	fetch?: typeof globalThis.fetch,
	cluster?: string | undefined
): Promise<LicenseStatus> {
	void fetch;
	void cluster;
	return { state: 'invalid', enforced: false };
}
