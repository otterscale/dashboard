/**
 * The Keycloak language tag for each dashboard locale. The dashboard's locales are
 * Paraglide's (`project.inlang/settings.json`); Keycloak's are the realm's supported
 * locales, and the two don't share tags: Traditional Chinese is `zh-hant` here and
 * `zh-TW` there.
 */
const KEYCLOAK_LOCALES: Record<string, string> = {
	en: 'en',
	'zh-hant': 'zh-TW'
};

/**
 * The `ui_locales` value that makes Keycloak's login page use the dashboard's
 * language, or undefined for a locale Keycloak has no counterpart for. Without the
 * parameter the login page follows the browser's Accept-Language while the dashboard
 * follows its own saved locale, so the two can disagree across one sign-in.
 */
export function keycloakUiLocale(locale: string): string | undefined {
	return KEYCLOAK_LOCALES[locale.toLowerCase()];
}

/** The dashboard locale for a Keycloak language tag, or undefined when there is none. */
export function dashboardLocale(keycloakLocale: string): string | undefined {
	const tag = keycloakLocale.toLowerCase();
	return Object.keys(KEYCLOAK_LOCALES).find(
		(locale) => KEYCLOAK_LOCALES[locale].toLowerCase() === tag
	);
}

/**
 * Whether the ID token's `locale` claim is a language the user has just picked on the
 * login page, and so one the dashboard should switch to.
 *
 * Keycloak only sets the claim once the user has used the login page's language
 * selector, and from then on repeats that choice on every sign-in, including ones
 * where the selector was not touched and the page was shown in another language
 * through `ui_locales`. Taking the claim at face value would therefore undo a
 * language the user later picked inside the dashboard, on their next sign-in. So the
 * claim only counts when it differs from the one seen at the previous sign-in from
 * this browser: that is when the selector was used.
 *
 * Known gap: picking, on the login page, the same language Keycloak already
 * remembers is not detected, because the claim does not change.
 */
export function isNewKeycloakLocale(claim: unknown, lastSeen: string | undefined): claim is string {
	return typeof claim === 'string' && claim !== '' && claim !== lastSeen;
}
