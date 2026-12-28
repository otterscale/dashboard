import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { groupRef, type KeycloakGroup } from './directory-group';

const attributes = (all: Record<string, string>) =>
	Object.fromEntries(Object.entries(all).map(([key, value]) => [key, [value]]));

const ref = (group: KeycloakGroup) => groupRef(group, 30);

describe('groupRef', () => {
	it('names an Active Directory group and its OU', () => {
		expect(
			ref({
				id: '1',
				name: 'lii62qxP/0OD32SrOz2Ojw==',
				path: '/lii62qxP~/0OD32SrOz2Ojw==',
				attributes: attributes({
					sAMAccountName: 'QA',
					distinguishedName: 'CN=QA,OU=Groups,OU=Taipei,DC=corp,DC=example,DC=com'
				})
			})
		).toEqual({
			id: '1',
			name: 'QA',
			ou: 'corp.example.com/Taipei/Groups'
		});
	});

	it('names an OpenLDAP group', () => {
		const ldap = attributes({ cn: 'qa', entryDN: 'cn=qa,ou=groups,dc=example,dc=org' });
		expect(ref({ id: '1', name: 'x', attributes: ldap })).toEqual({
			id: '1',
			name: 'qa',
			ou: 'example.org/groups'
		});
	});

	it('reads escaped characters in a distinguished name', () => {
		const dn = String.raw`CN=R&D\, Storage/AI,OU=\E5\8C\97\E5\8D\80,OU=A\\B\2C C,DC=corp`;
		const ad = attributes({ sAMAccountName: 'RD', distinguishedName: dn });
		expect(ref({ id: '1', name: 'x', attributes: ad }).ou).toBe('corp/A\\B, C/北區');
	});

	it("shows Keycloak's own groups under their name and parents", () => {
		expect(ref({ id: '1', name: 'harbor', path: '/harbor' })).toEqual({
			id: '1',
			name: 'harbor'
		});
		expect(ref({ id: '1', name: 'ops', path: '/teams/north/ops' })).toEqual({
			id: '1',
			name: 'ops',
			ou: 'teams/north'
		});
	});

	it('says which groups have subgroups', () => {
		expect(ref({ id: '1', name: 'teams', subGroupCount: 2 }).hasSubgroups).toBe(true);
		expect(ref({ id: '1', name: 'teams', subGroupCount: 0 }).hasSubgroups).toBeUndefined();
	});

	describe('for a group that is missing in the directory', () => {
		beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-28T23:30:00Z') }));
		afterEach(() => void vi.useRealTimers());

		const missing = (since: string, removalDays: number | null) =>
			groupRef({ id: '1', name: 'x', attributes: { 'missing-since': [since] } }, removalDays)
				.missing;

		it.each([
			['2026-12-28', 30],
			['2026-12-27', 29],
			['2026-11-29', 1],
			['2026-11-28', 0],
			['2026-01-01', 0]
		])('since %s, %i days are left of 30', (since, daysLeft) => {
			expect(missing(since, 30)).toEqual({ daysLeft });
		});

		it('promises no removal when nothing removes groups', () => {
			expect(missing('2026-12-27', null)).toEqual({});
		});

		it('promises no removal of a group with subgroups', () => {
			const attributes = { 'missing-since': ['2026-12-27'] };
			expect(ref({ id: '1', name: 'x', subGroupCount: 1, attributes })).toEqual({
				id: '1',
				name: 'x',
				hasSubgroups: true,
				missing: {}
			});
		});
	});
});
