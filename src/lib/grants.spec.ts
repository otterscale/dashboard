import { describe, expect, it } from 'vitest';

import { grantNameProblem, parseGrantName } from './grants';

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
