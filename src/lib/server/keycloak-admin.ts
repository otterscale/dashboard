import * as env from '$app/env/private';

export class KeycloakError extends Error {
	constructor(
		readonly status: number,
		message: string,
		options?: ErrorOptions
	) {
		super(message, options);
		this.name = 'KeycloakError';
	}
}

type Query = Record<string, string | number | boolean>;

export interface KeycloakAdmin {
	get<T>(path: string[], query?: Query): Promise<T>;
}

export async function asServiceAccount(): Promise<KeycloakAdmin> {
	const headers = { Authorization: `Bearer ${await serviceAccountToken()}` };
	return {
		get: async (path, query = {}) => {
			const response = await ask(adminUrl(path, query), { headers });
			if (!response.ok) {
				const cause = `GET /${path.join('/')}: ${await response.text()}`;
				const status = `${response.status} ${response.statusText}`.trim();
				const message = `Keycloak answered ${status} to the dashboard's own service account`;
				if (response.status !== 404) console.error(message, cause);
				throw new KeycloakError(response.status, message, { cause });
			}
			return response.json();
		}
	};
}

async function ask(url: string, init: RequestInit): Promise<Response> {
	try {
		return await fetch(url, init);
	} catch (cause) {
		throw new Error('Could not reach Keycloak', { cause });
	}
}

function realmUrl(): string {
	if (!env.KEYCLOAK_REALM_URL) {
		throw new Error('KEYCLOAK_REALM_URL is not configured');
	}
	return env.KEYCLOAK_REALM_URL;
}

function adminUrl(path: string[], query: Query): string {
	const segments = path.map((segment) => {
		// fetch() resolves the dots against the rest of the URL, encoded or not, and
		// an empty segment names the list instead of one entry.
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
	const response = await ask(`${realmUrl()}/protocol/openid-connect/token`, {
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
