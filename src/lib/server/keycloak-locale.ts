// Dashboard locale -> Keycloak language tag. The two do not share tags.
const KEYCLOAK_LOCALES: Record<string, string> = {
	en: 'en',
	'zh-hant': 'zh-TW'
};

/** The `ui_locales` value for a dashboard locale. */
export function keycloakUiLocale(locale: string): string | undefined {
	return KEYCLOAK_LOCALES[locale.toLowerCase()];
}

/** The dashboard locale for a Keycloak language tag. */
export function dashboardLocale(keycloakLocale: string): string | undefined {
	const tag = keycloakLocale.toLowerCase();
	return Object.keys(KEYCLOAK_LOCALES).find(
		(locale) => KEYCLOAK_LOCALES[locale].toLowerCase() === tag
	);
}

/**
 * Whether the ID token `locale` claim is a language just picked on the login page.
 * Keycloak repeats the last picked language on every sign-in, so only a claim that
 * differs from the previous one counts; otherwise it would undo a language chosen
 * later inside the dashboard.
 */
export function isNewKeycloakLocale(claim: unknown, lastSeen: string | undefined): claim is string {
	return typeof claim === 'string' && claim !== '' && claim !== lastSeen;
}
