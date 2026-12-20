import { KeyCloak } from 'arctic';

import * as env from '$app/env/private';
import * as publicEnv from '$app/env/public';
import { resolve } from '$app/paths';

export const keycloak = new KeyCloak(
	env.KEYCLOAK_REALM_URL ?? '',
	env.KEYCLOAK_CLIENT_ID ?? '',
	env.KEYCLOAK_CLIENT_SECRET ?? '',
	`${publicEnv.PUBLIC_WEB_URL}${resolve('/login/callback')}`
);
