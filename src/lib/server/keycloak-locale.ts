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
