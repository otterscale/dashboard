import { asServiceAccount, type KeycloakAdmin, KeycloakError } from './keycloak-admin';

export interface GetUsersOptions {
	search?: string;
	first?: number;
	max?: number;
}

export interface User {
	id: string;
	createdTimestamp: number;
	username: string;
	enabled: boolean;
	totp: boolean;
	emailVerified: boolean;
	firstName?: string;
	lastName?: string;
	email?: string;
	disableableCredentialTypes?: string[];
	requiredActions?: string[];
	notBefore?: number;
	access?: {
		manageGroupMembership: boolean;
		view: boolean;
		mapRoles: boolean;
		impersonate: boolean;
		manage: boolean;
	};
	attributes?: Record<string, string[]>;
}

export async function getUserBySubject(subject: string): Promise<User | null> {
	const keycloak = await asServiceAccount();
	try {
		return await keycloak.get<User>(['users', subject]);
	} catch (e) {
		if (e instanceof KeycloakError && e.status === 404) return null;
		throw e;
	}
}

export async function getUsers(options: GetUsersOptions = {}): Promise<User[]> {
	const { search = '', first = 0, max = 10 } = options;
	const keycloak = await asServiceAccount();

	const [users, serviceAccountUsers] = await Promise.all([
		keycloak.get<User[]>(['users'], { first, max, ...(search && { search }) }),
		serviceAccounts(keycloak, max)
	]);

	if (search) {
		const lowerSearch = search.toLowerCase();
		const filtered = serviceAccountUsers.filter(
			(u) =>
				u.username?.toLowerCase().includes(lowerSearch) ||
				u.firstName?.toLowerCase().includes(lowerSearch) ||
				u.lastName?.toLowerCase().includes(lowerSearch) ||
				u.email?.toLowerCase().includes(lowerSearch)
		);
		return [...users, ...filtered];
	}

	return [...users, ...serviceAccountUsers];
}

/** Keycloak names them "service-account-<clientId>". Failing to list them leaves the users. */
function serviceAccounts(keycloak: KeycloakAdmin, max: number): Promise<User[]> {
	return keycloak
		.get<User[]>(['users'], { first: 0, max, username: 'service-account-' })
		.catch(() => []);
}
