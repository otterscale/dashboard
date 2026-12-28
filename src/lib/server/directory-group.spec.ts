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
				path: '/lii62qxP~/0OD32SrOz2Ojw==',
				attributes: attributes({
					sAMAccountName: 'QA',
					distinguishedName: 'CN=QA,OU=Groups,OU=Taipei,DC=corp,DC=example,DC=com',
					'missing-since': '2026-12-28'
				})
			})
		).toEqual({
			id: '1',
			name: 'QA',
			ou: 'corp.example.com/Taipei/Groups',
			missingSince: '2026-12-28'
		});
	});

	it('names an OpenLDAP group', () => {
		const ldap = attributes({ cn: 'qa', entryDN: 'cn=qa,ou=groups,dc=example,dc=org' });
		expect(groupRef({ id: '1', name: 'x', attributes: ldap })).toEqual({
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

	it("shows Keycloak's own groups under their name and parents", () => {
		expect(groupRef({ id: '1', name: 'harbor', path: '/harbor' })).toEqual({
			id: '1',
			name: 'harbor'
		});
		expect(groupRef({ id: '1', name: 'ops', path: '/teams/north/ops' })).toEqual({
			id: '1',
			name: 'ops',
			ou: 'teams/north'
		});
	});
});
