/* eslint-disable @typescript-eslint/no-explicit-any */
// Placeholder — the enterprise edition overlays this file (ee/src).
import type { Client } from '@connectrpc/connect';
import type { ResourceService } from '@otterscale/api/resource/v1';

export const PLATFORM_LICENSE_NAME = 'license-hci';
export const LICENSE_RESOURCE = '';
export const CLUSTER_FINGERPRINT_RESOURCE = '';
export const CLUSTER_FINGERPRINT_NAME = '';

type ResourceClient = Client<typeof ResourceService>;

export async function fetchLicense(
	client: ResourceClient,
	cluster: string,
	group: string,
	version: string,
	name: string
): Promise<any | null> {
	void client;
	void cluster;
	void group;
	void version;
	void name;
	return null;
}

export async function applyLicenseToken(
	client: ResourceClient,
	cluster: string,
	group: string,
	version: string,
	name: string,
	token: string,
	exists: boolean
): Promise<void> {
	void client;
	void cluster;
	void group;
	void version;
	void name;
	void token;
	void exists;
}

export async function waitForLicensePhase(
	client: ResourceClient,
	cluster: string,
	group: string,
	version: string,
	name: string,
	attempts = 10
): Promise<void> {
	void client;
	void cluster;
	void group;
	void version;
	void name;
	void attempts;
}

export async function waitForLicenseGone(
	client: ResourceClient,
	cluster: string,
	group: string,
	version: string,
	name: string,
	attempts = 10
): Promise<void> {
	void client;
	void cluster;
	void group;
	void version;
	void name;
	void attempts;
}

export async function fetchClusterFingerprint(
	client: ResourceClient,
	cluster: string,
	group: string,
	version: string
): Promise<any | null> {
	void client;
	void cluster;
	void group;
	void version;
	return null;
}

export async function triggerClusterFingerprintExport(
	client: ResourceClient,
	cluster: string,
	group: string,
	version: string,
	onUpdate: (fingerprint: any | null) => void
): Promise<void> {
	void client;
	void cluster;
	void group;
	void version;
	void onUpdate;
}
