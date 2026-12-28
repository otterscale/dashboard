import * as env from '$app/env/private';
import { type GrantName, parseGrantName, PLATFORM_ADMIN_GRANT } from '$lib/grants';

import { asServiceAccount, type KeycloakAdmin } from './keycloak-admin';

interface Client {
	id: string;
	clientId: string;
}

interface Role {
	id: string;
	name: string;
}

/** The grants that are neither listed nor changed here: they make people admins. */
export function reservedGrants(): string[] {
	if (!env.HARBOR_ADMIN_GRANT) {
		throw new Error('HARBOR_ADMIN_GRANT is not configured');
	}
	return [PLATFORM_ADMIN_GRANT, env.HARBOR_ADMIN_GRANT];
}

/** Every grant that a workspace or a cluster can be given, by name. */
export async function listGrantNames(): Promise<GrantName[]> {
	const reserved = reservedGrants();
	const keycloak = await asServiceAccount();
	const roles = await keycloak.get<Role[]>(['clients', await dashboardClient(keycloak), 'roles']);
	return roles
		.flatMap(({ name }) => parseGrantName(name, reserved) ?? [])
		.sort((a, b) => a.localeCompare(b));
}

/** Keycloak's own ID of the dashboard's client, which only the dashboard itself may look up. */
async function dashboardClient(keycloak: KeycloakAdmin): Promise<string> {
	const clientId = env.KEYCLOAK_CLIENT_ID ?? '';
	const clients = await keycloak.get<Client[]>(['clients'], { clientId });
	const client = clients.find((candidate) => candidate.clientId === clientId);
	if (!client) {
		throw new Error(`Keycloak shows the dashboard no client named ${JSON.stringify(clientId)}`);
	}
	return client.id;
}
