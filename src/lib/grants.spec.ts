import { describe, expect, it } from 'vitest';

import {
	type ClusterUse,
	grantNameProblem,
	parseGrantName,
	sameUse,
	suggestGrantName
} from './grants';

const reserved = ['registry_admin'];

describe('grantNameProblem', () => {
	it.each([
		['', 'empty'],
		['   ', 'empty'],
		[' ml-dev', 'blank_ends'],
		['ml-dev ', 'blank_ends'],
		['ml-dev\u00a0', 'blank_ends'],
		['a/b', 'characters'],
		['a\\b', 'characters'],
		['a\nb', 'characters'],
		['a\u0000b', 'characters'],
		['a\u007fb', 'characters'],
		['a\u0085b', 'characters'],
		['a\ud800b', 'characters'],
		['.', 'dots'],
		['..', 'dots'],
		['oidc:ml-dev', 'prefix'],
		['a'.repeat(256), 'too_long'],
		['群'.repeat(256), 'too_long'],
		['admin', 'reserved'],
		['registry_admin', 'reserved']
	])('refuses %j as %s', (name, problem) => {
		expect(grantNameProblem(name, reserved)).toBe(problem);
		expect(parseGrantName(name, reserved)).toBeNull();
	});

	it.each([
		'ml-dev',
		'R&D, 儲存 (北區) #1',
		'...',
		'a..b',
		'%2e%2e',
		'a?b;c+d',
		'admins',
		'Admin',
		'my oidc:group',
		'a'.repeat(255),
		'😀'.repeat(255)
	])('accepts %j', (name) => {
		expect(parseGrantName(name, reserved)).toBe(name);
	});
});

describe('suggestGrantName', () => {
	it.each([
		['ML-Team', 'ML-Team'],
		['R&D, Storage/AI', 'R&D, Storage-AI'],
		['a\\b\nc', 'a-b-c'],
		['  qa ', 'qa'],
		['oidc:qa', 'oidc-qa'],
		['..', '-']
	])('turns %j into %j', (group, name) => {
		expect(suggestGrantName(group)).toBe(name);
		expect(grantNameProblem(name, reserved)).toBeNull();
	});

	it('cuts a long name', () => {
		expect(grantNameProblem(suggestGrantName('群'.repeat(300)), reserved)).toBeNull();
	});
});

describe('sameUse', () => {
	const used: ClusterUse = {
		cluster: 'a',
		state: 'used',
		by: [
			{ kind: 'workspace', name: 'x' },
			{ kind: 'binding', name: 'y' }
		]
	};
	const unchecked = (reason: string, ...resources: string[]) =>
		resources.map((resource) => ({ resource, reason }));
	const unknown: ClusterUse = {
		cluster: 'b',
		state: 'unknown',
		unchecked: unchecked('timeout', 'workspaces', 'rolebindings')
	};

	it('ignores order and the wording of a reason', () => {
		const reordered = { ...used, by: [...used.by].reverse() };
		const refused = { ...unknown, unchecked: unchecked('refused', 'rolebindings', 'workspaces') };
		expect(sameUse([used, unknown], [refused, reordered])).toBe(true);
	});

	it('sees that something else could not be checked', () => {
		const partly: ClusterUse = { ...used, unchecked: unchecked('timeout', 'rolebindings') };
		expect(sameUse([used], [partly])).toBe(false);
		expect(sameUse([partly], [{ ...partly }])).toBe(true);
		const others = unchecked('timeout', 'workspaces');
		expect(sameUse([partly], [{ ...partly, unchecked: others }])).toBe(false);
		expect(sameUse([unknown], [{ ...unknown, unchecked: others }])).toBe(false);
	});

	it('sees another cluster, state or place', () => {
		expect(sameUse([used, unknown], [used])).toBe(false);
		expect(sameUse([unknown], [{ cluster: 'b', state: 'unused' }])).toBe(false);
		expect(sameUse([used], [{ ...used, by: used.by.slice(1) }])).toBe(false);
	});
});
