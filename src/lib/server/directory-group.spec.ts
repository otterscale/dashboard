import { describe, expect, it } from 'vitest';

import { groupRef } from './directory-group';

const attributes = (all: Record<string, string>) =>
	Object.fromEntries(Object.entries(all).map(([key, value]) => [key, [value]]));

describe('groupRef', () => {
	it('names an Active Directory group and its OU', () => {
		expect(
			groupRef({
				id: '1',
				name: 'lii62qxP/0OD32SrOz2Ojw==',
				path: '/lii62qxP/0OD32SrOz2Ojw==',
				attributes: attributes({
					sAMAccountName: 'QA',
					distinguishedName: 'CN=QA,OU=Groups,OU=Taipei,DC=corp,DC=example,DC=com'
				})
			})
		).toEqual({ id: '1', name: 'QA', ou: 'corp.example.com/Taipei/Groups' });
	});

	it('names an OpenLDAP group', () => {
		const ldap = attributes({ cn: 'qa', entryDN: 'cn=qa,ou=groups,dc=example,dc=org' });
		expect(groupRef({ id: '1', name: 'x', path: '/x', attributes: ldap })).toEqual({
			id: '1',
			name: 'qa',
			ou: 'example.org/groups'
		});
	});

	it('reads escaped characters in a distinguished name', () => {
		const dn = String.raw`CN=R&D\, Storage/AI,OU=\E5\8C\97\E5\8D\80,OU=A\\B\2C C,DC=corp`;
		const ad = attributes({ sAMAccountName: 'RD', distinguishedName: dn });
		expect(groupRef({ id: '1', name: 'x', attributes: ad }).ou).toBe('corp/A\\B, C/北區');
	});

	it('does not read letters after an escaped backslash as a byte', () => {
		const dn = String.raw`CN=RD,OU=HQ\\DEV,DC=corp`;
		const ad = attributes({ sAMAccountName: 'RD', distinguishedName: dn });
		expect(groupRef({ id: '1', name: 'x', attributes: ad }).ou).toBe('corp/HQ\\DEV');
	});

	it.each([
		['harbor', '/harbor', 'Keycloak'],
		['ops', '/teams/north/ops', 'Keycloak/teams/north'],
		['a/b', '/teams/a/b', 'Keycloak/teams']
	])("says that %s is Keycloak's own, and what is above it", (name, path, ou) => {
		expect(groupRef({ id: '1', name, path })).toEqual({ id: '1', name, ou });
	});

	it('does not call a directory group without an OU one of Keycloak', () => {
		const ad = attributes({ sAMAccountName: 'QA' });
		expect(groupRef({ id: '1', name: 'x', path: '/x', attributes: ad })).toEqual({
			id: '1',
			name: 'QA'
		});
	});

	it('marks a group that does not match the directory, and keeps the name the directory gave it', () => {
		const ad = attributes({ sAMAccountName: 'QA', 'missing-since': '2026-12-28' });
		expect(groupRef({ id: '1', name: 'renamed', attributes: ad })).toEqual({
			id: '1',
			name: 'QA',
			missing: true
		});
	});
});
