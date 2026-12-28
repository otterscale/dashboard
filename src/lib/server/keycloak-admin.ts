import * as env from '$app/env/private';

import type { Session } from './session';

type Caller = 'service-account' | 'signed-in-user';

/** Keycloak answered, and refused. */
export class KeycloakError extends Error {
	constructor(
		readonly status: number,
		/** Whose request it was. */
		readonly caller: Caller,
		message: string
	) {
		super(message);
		this.name = 'KeycloakError';
	}
}

type Query = Record<string, string | number | boolean>;

/**
 * Keycloak's Admin API, called as one identity. A path is a list of segments,
 * so that a name in it cannot reach another endpoint.
 */
export interface KeycloakAdmin {
	get<T>(path: string[], query?: Query): Promise<T>;
	post(path: string[], body: unknown): Promise<void>;
	delete(path: string[], body?: unknown): Promise<void>;
}

/** Calls Keycloak as the dashboard itself, which can look up but not change anything. */
export async function asServiceAccount(): Promise<KeycloakAdmin> {
	return keycloakAdmin('service-account', await serviceAccountToken());
}

/** Calls Keycloak as the signed-in user, who can do what Keycloak lets them. */
export function asSignedInUser(session: Session): KeycloakAdmin {
	return keycloakAdmin('signed-in-user', session.tokenSet.accessToken);
}

function keycloakAdmin(caller: Caller, accessToken: string): KeycloakAdmin {
	async function send(method: string, path: string[], query: Query, body?: unknown) {
		const response = await fetch(adminUrl(path, query), {
			method,
			headers: {
				Authorization: `Bearer ${accessToken}`,
				...(body !== undefined && { 'Content-Type': 'application/json' })
			},
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		if (!response.ok) {
			const answer = await response.text();
			// That something is not there is for the caller to judge.
			if (response.status !== 404) {
				console.error(
					`Keycloak answered ${response.status} to ${method} /${path.join('/')}`,
					answer
				);
			}
			throw new KeycloakError(
				response.status,
				caller,
				`Keycloak answered ${response.status} ${response.statusText}`.trim()
			);
		}
		return response;
	}

	return {
		get: async (path, query = {}) => (await send('GET', path, query)).json(),
		post: async (path, body) => void (await send('POST', path, {}, body)),
		delete: async (path, body) => void (await send('DELETE', path, {}, body))
	};
}

function realmUrl(): string {
	if (!env.KEYCLOAK_REALM_URL) {
		throw new Error('KEYCLOAK_REALM_URL is not configured');
	}
	return env.KEYCLOAK_REALM_URL;
}

function adminUrl(path: string[], query: Query): string {
	const segments = path.map((segment) => {
		// fetch() resolves these against the rest of the URL, encoded or not.
		if (['', '.', '..'].includes(segment)) {
			throw new Error(`Not a path segment: ${JSON.stringify(segment)}`);
		}
		return encodeURIComponent(segment);
	});
	const search = new URLSearchParams(
		Object.entries(query).map(([key, value]) => [key, String(value)])
	);
	const base = realmUrl().replace('/realms/', '/admin/realms/');
	return `${base}/${segments.join('/')}${search.size > 0 ? `?${search}` : ''}`;
}

async function serviceAccountToken(): Promise<string> {
	const response = await fetch(`${realmUrl()}/protocol/openid-connect/token`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			grant_type: 'client_credentials',
			client_id: env.KEYCLOAK_CLIENT_ID ?? '',
			client_secret: env.KEYCLOAK_CLIENT_SECRET ?? ''
		})
	});
	if (!response.ok) {
		throw new Error(`Failed to sign the dashboard in to Keycloak: ${response.status}`);
	}
	const { access_token: accessToken } = (await response.json()) as { access_token?: string };
	if (!accessToken) {
		throw new Error('Access token is missing');
	}
	return accessToken;
}
