import { describe, expect, it } from 'vitest';

import { matching } from './combobox';

describe('the options of a combobox', () => {
	const options = [{ label: 'oidc:qa' }, { label: 'ops' }];

	it.each([
		['', ['oidc:qa', 'ops']],
		['ops ', ['ops']],
		[' qa', ['oidc:qa']],
		['dev', []]
	])('match %j without the blanks around it', (typed, labels) => {
		expect(matching(options, typed).map(({ label }) => label)).toEqual(labels);
	});
});
