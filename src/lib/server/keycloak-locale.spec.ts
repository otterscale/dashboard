import { describe, expect, it } from 'vitest';

import { locales } from '$lib/paraglide/runtime';

import { keycloakUiLocale } from './keycloak-locale';

describe('keycloakUiLocale', () => {
	it('maps the dashboard locales to Keycloak language tags', () => {
		expect(keycloakUiLocale('en')).toBe('en');
		expect(keycloakUiLocale('zh-hant')).toBe('zh-TW');
	});

	it('ignores case', () => {
		expect(keycloakUiLocale('zh-Hant')).toBe('zh-TW');
	});

	it('returns undefined for a locale Keycloak has no counterpart for', () => {
		expect(keycloakUiLocale('fr')).toBeUndefined();
	});

	// A locale added to the dashboard without a Keycloak tag would silently fall back
	// to the browser's language on the login page.
	it('covers every dashboard locale', () => {
		for (const locale of locales) {
			expect(keycloakUiLocale(locale), locale).toBeDefined();
		}
	});
});
