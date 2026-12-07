import { describe, expect, it } from 'vitest';

import { locales } from '$lib/paraglide/runtime';

import { dashboardLocale, isNewKeycloakLocale, keycloakUiLocale } from './keycloak-locale';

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

describe('dashboardLocale', () => {
	it('maps Keycloak language tags back to dashboard locales', () => {
		expect(dashboardLocale('en')).toBe('en');
		expect(dashboardLocale('zh-TW')).toBe('zh-hant');
		expect(dashboardLocale('zh-tw')).toBe('zh-hant');
	});

	it('returns undefined for a language the dashboard does not have', () => {
		expect(dashboardLocale('ja')).toBeUndefined();
	});

	it('round-trips every dashboard locale', () => {
		for (const locale of locales) {
			expect(dashboardLocale(keycloakUiLocale(locale) ?? '')).toBe(locale);
		}
	});
});

describe('isNewKeycloakLocale', () => {
	it('accepts the first claim seen from this browser', () => {
		expect(isNewKeycloakLocale('en', undefined)).toBe(true);
	});

	it('accepts a claim that changed since the previous sign-in', () => {
		expect(isNewKeycloakLocale('zh-TW', 'en')).toBe(true);
	});

	// The user picked `en` on the login page once, then switched the dashboard to
	// another language. Keycloak keeps sending `en`; it must not win again.
	it('ignores a claim Keycloak is only repeating', () => {
		expect(isNewKeycloakLocale('en', 'en')).toBe(false);
	});

	it('ignores a missing or malformed claim', () => {
		expect(isNewKeycloakLocale(undefined, undefined)).toBe(false);
		expect(isNewKeycloakLocale('', 'en')).toBe(false);
		expect(isNewKeycloakLocale(42, 'en')).toBe(false);
	});
});
