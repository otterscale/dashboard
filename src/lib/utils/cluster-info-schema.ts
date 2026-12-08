/**
 * Structural validation rules for the import-cluster wizard's "cluster info"
 * fields (externalAddress / nodePortRange / inferenceURL), used by the client
 * form (import-cluster-external.svelte) to fail fast before the request goes
 * out. They mirror core.validateClusterInfo in the otterscale API
 * (internal/core/agent_values.go), which is the authority — it re-checks every
 * field on LinkService.IssueAgentValues — and in turn the otterscale-agent
 * chart's own `templates/validate.yaml`: externalAddress is a bare host (both a
 * scheme and a trailing `:port` are rejected), inferenceURL is an absolute
 * http(s):// URL.
 *
 * externalAddress is stricter here than in the API: the API only rejects a
 * scheme and a port, so a mistyped IP such as `190.168.01` got through and the
 * cluster ended up with an address nothing can reach. The form also requires
 * the value to be a well-formed IPv4 address, IPv6 address or host name.
 *
 * Deliberately free of `title`/`errorMessage`: those are i18n'd display
 * concerns the client layers on top per field. This file only owns the rules.
 *
 * nodePortRange is a `{ min, max }` object (rather than one "min-max" string)
 * specifically so "min < max" is expressible as a JSON Schema rule via ajv's
 * `$data` cross-field reference, instead of a hand-written check. The API and
 * the chart both want a single "min-max" string — that join happens once, in
 * import-cluster-external.svelte, right before the value is sent.
 */

/**
 * Usable TCP port range. Port 0 is reserved (means "any" at the socket layer),
 * so a NodePort range can't start there. The chart doesn't constrain this
 * further — Kubernetes' own default service-node-port-range is 30000-32767, but
 * a cluster can be configured wider, so this only rejects impossible values.
 */
export const NODE_PORT_MIN = 1;
export const NODE_PORT_MAX = 65535;

// The three shapes externalAddress may take. Each fragment is unanchored; the
// schema below joins them into one anchored pattern. `-` is escaped (`\-`) so
// the result is also valid under the `v` flag, which browsers use to compile
// the HTML `pattern` attribute sjsf renders it into.
const IPV4_OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
// Four octets of 0-255, no leading zeros (`01` reads as octal in some parsers).
const IPV4 = `(?:${IPV4_OCTET}\\.){3}${IPV4_OCTET}`;
// Hex groups and colons with at least two colons, optionally ending in an
// embedded IPv4 (`::ffff:192.0.2.1`). Loose on purpose: it tells an IPv6
// literal from a `host:port`, it does not check the group count.
const IPV6 = `(?=[^:]*:[^:]*:)[0-9A-Fa-f:]{2,39}(?:(?<=:)${IPV4})?`;
// RFC 1123 labels. The last label can't be all digits, so a dotted number that
// is not a valid IPv4 (`190.168.01`, `1.2.3.4.5`, `256.1.1.1`) is not a host name.
const HOST_LABEL = '[A-Za-z0-9](?:[A-Za-z0-9\\-]{0,61}[A-Za-z0-9])?';
const HOSTNAME = `(?=.{1,253}$)(?:${HOST_LABEL}\\.)*(?!\\d+$)${HOST_LABEL}`;

export const EXTERNAL_ADDRESS_PATTERN = `^(?:${IPV4}|${IPV6}|${HOSTNAME})$`;

// inferenceURL is deliberately absent: it's optional. Its format (an absolute
// http(s):// URL) is still checked below whenever a value is present.
export const CLUSTER_INFO_REQUIRED_FIELDS = ['externalAddress', 'nodePortRange'] as const;

// The two fields required *within* nodePortRange (the object itself is required
// by CLUSTER_INFO_REQUIRED_FIELDS above).
export const NODE_PORT_RANGE_REQUIRED_FIELDS = ['min', 'max'] as const;

/**
 * Validates against `{ externalAddress, nodePortRange: { min, max }, inferenceURL }`.
 * Requires an ajv instance compiled with `$data: true` (nodePortRange.min/max
 * cross-reference each other to enforce min < max).
 */
export const clusterInfoFieldsSchema = {
	type: 'object',
	required: CLUSTER_INFO_REQUIRED_FIELDS,
	properties: {
		externalAddress: {
			// A well-formed IPv4 address, IPv6 address or host name, and nothing else:
			// no scheme, no path, and no `:port` (a single-colon `host:port` matches
			// none of the three). The port comes from nodePortRange.
			type: 'string',
			pattern: EXTERNAL_ADDRESS_PATTERN
		},
		nodePortRange: {
			type: 'object',
			required: NODE_PORT_RANGE_REQUIRED_FIELDS,
			properties: {
				// min < max is enforced from both sides ($data cross-references the
				// sibling field, so an ajv instance compiled with `$data: true` is
				// required): a bad order flags *both* inputs, not just one. An empty
				// sibling makes the $data pointer resolve to undefined, which ajv skips
				// — the `required` rule on this object is what catches a missing value.
				min: {
					type: 'integer',
					minimum: NODE_PORT_MIN,
					maximum: NODE_PORT_MAX,
					exclusiveMaximum: { $data: '1/max' }
				},
				max: {
					type: 'integer',
					minimum: NODE_PORT_MIN,
					maximum: NODE_PORT_MAX,
					exclusiveMinimum: { $data: '1/min' }
				}
			}
		},
		// Optional (not in CLUSTER_INFO_REQUIRED_FIELDS): an empty string passes;
		// a non-empty value must be an absolute http(s):// URL, matching the
		// otterscale-agent chart's `hasPrefix "http://"/"https://"` check.
		inferenceURL: {
			type: 'string',
			pattern: '^(https?://.+)?$'
		}
	}
} as const;
