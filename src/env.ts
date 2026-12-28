import { defineEnvVars } from '@sveltejs/kit/env';

// Every variable is read when the app starts, not at build time, and none is required here:
// a deployment that leaves one out starts as before, and the code that needs it says so.
const optional = (value: string | undefined) => value;

export const variables = defineEnvVars({
	API_URL: { schema: optional },
	GROUP_REMOVAL_DAYS: { schema: optional },
	HARBOR_ADMIN_GRANT: { schema: optional },
	KEYCLOAK_CLIENT_ID: { schema: optional },
	KEYCLOAK_CLIENT_SECRET: { schema: optional },
	KEYCLOAK_REALM_URL: { schema: optional },
	NODE_EXTRA_CA_CERTS: { schema: optional },
	REDIS_URL: { schema: optional },
	PUBLIC_APP_VERSION: { public: true, schema: optional },
	PUBLIC_HARBOR_URL: { public: true, schema: optional },
	PUBLIC_WEB_URL: { public: true, schema: optional }
});
