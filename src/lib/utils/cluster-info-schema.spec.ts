import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';

import { clusterInfoFieldsSchema, EXTERNAL_ADDRESS_PATTERN } from './cluster-info-schema';

const validate = new Ajv({ allErrors: true, strict: true, $data: true }).compile(
	clusterInfoFieldsSchema
);

function accepts(externalAddress: string): boolean {
	return validate({ externalAddress, nodePortRange: { min: 30000, max: 32767 } }) as boolean;
}

describe('externalAddress', () => {
	it.each([
		'192.0.2.1',
		'10.102.197.168',
		'0.0.0.0',
		'255.255.255.255',
		'::1',
		'2001:db8::1',
		'fe80::1ff:fe23:4567:890a',
		'::ffff:192.0.2.1',
		'localhost',
		'node-1',
		'cluster.example.com',
		'1node.example.com',
		'3com'
	])('accepts %s', (value) => {
		expect(accepts(value)).toBe(true);
	});

	it.each([
		// OTTERSCALE-421: dotted numbers that are not an IPv4 address.
		'190.168.01',
		'192.168.1',
		'1.2.3.4.5',
		'256.1.1.1',
		'192.168.1.999',
		'192.168.01.1',
		'192.168.1.',
		'.192.168.1.1',
		// A scheme, a port or a path.
		'https://192.0.2.1',
		'192.0.2.1:6443',
		'cluster.example.com:6443',
		'cluster.example.com/path',
		// Not a host name.
		'',
		' ',
		'my host',
		'my_host',
		'-node',
		'node-',
		'example..com'
	])('rejects %j', (value) => {
		expect(accepts(value)).toBe(false);
	});

	it('compiles under the v flag, which browsers use for the pattern attribute', () => {
		expect(() => new RegExp(EXTERNAL_ADDRESS_PATTERN, 'v')).not.toThrow();
	});
});
