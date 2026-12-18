import { InstantVector, PrometheusDriver, QueryResult, RangeVector } from 'prometheus-query';

import type { ChartConfig } from '$lib/components/ui/chart/index.js';
import { m } from '$lib/messages';

/*
 * The OtterScale server answers metrics at three scopes.
 *
 * Cluster scope (`/proxy/<cluster>/prometheus`) takes any query, but only from
 * viewers with cluster metrics access (cluster-admin, or a binding to
 * otterscale:metrics-cluster-view); everyone else gets 403 whatever they ask.
 *
 * Namespace scope (`/proxy/<cluster>/prometheus-tenancy?namespace=<ns>`) takes
 * any query too, from anyone who may get pods in <ns>, rewritten by the server
 * to namespace="<ns>" the way prom-label-proxy does it. A namespace-scoped page
 * therefore only works with metrics whose `namespace` label is the tenant's —
 * see docs/metrics.md.
 *
 * Shared scope (`/proxy/<cluster>/prometheus-shared/<name>`) takes no PromQL:
 * the server runs one of its own named queries — cluster-wide numbers that
 * name no workload, per GPU card, per host, or a total — for the namespace
 * scope's callers as well as cluster viewers. See sharedMetrics.
 */

const PROXY_HEADERS = { 'x-proxy-target': 'api' };

/** `origin` is for tests; the browser uses same-origin paths. */
export function clusterPrometheusDriver(cluster: string, origin = ''): PrometheusDriver {
	return new PrometheusDriver({
		endpoint: `${origin}/proxy/${cluster}/prometheus`,
		baseURL: '/api/v1',
		headers: PROXY_HEADERS
	});
}

export function namespacePrometheusDriver(
	cluster: string,
	namespace: string,
	origin = ''
): PrometheusDriver {
	return new PrometheusDriver({
		endpoint: `${origin}/proxy/${cluster}/prometheus-tenancy`,
		baseURL: '/api/v1',
		headers: PROXY_HEADERS,
		// prometheus-query has no option for extra query parameters. It always
		// hands axios `params` as URLSearchParams, so the namespace is added there
		// — in the URL, where the server reads it, even when a body is sent.
		requestInterceptor: {
			onFulfilled: (config) => {
				const params =
					config.params instanceof URLSearchParams
						? config.params
						: new URLSearchParams(config.params ?? {});
				params.set('namespace', namespace);
				config.params = params;
				return config;
			}
		}
	});
}

/**
 * For pages that show one Workspace's namespace. Viewers with cluster metrics
 * access keep cluster scope, and with it the admin-only "all namespaces"
 * choice; everyone else gets namespace scope, or nothing when the Workspace
 * has no namespace to show.
 */
export function workspacePrometheusDriver(
	cluster: string,
	namespace: string,
	canViewClusterMetrics: boolean
): PrometheusDriver | null {
	if (canViewClusterMetrics) return clusterPrometheusDriver(cluster);
	return namespace ? namespacePrometheusDriver(cluster, namespace) : null;
}

export type DashboardBody = 'charts' | 'loading' | 'no-namespace' | 'empty';

/**
 * What a Workspace dashboard shows where its charts go. The driver is made on
 * mount, so until then the page is loading. A viewer without cluster scope
 * gets no driver when the Workspace's namespace is unknown — usually because
 * the Workspace could not be read — which is a state to explain, not to spin on.
 */
export function dashboardBody(state: {
	hasDriver: boolean;
	initialized: boolean;
	cluster: string;
	namespace: string;
}): DashboardBody {
	if (state.hasDriver) return 'charts';
	if (!state.cluster) return 'empty';
	if (!state.initialized) return 'loading';
	return state.namespace ? 'empty' : 'no-namespace';
}

/** The server's named cluster-wide queries (otterscale internal/handler/proxy_shared_catalog.go). */
export type SharedQueryName =
	| 'gpu-util'
	| 'gpu-fb-used'
	| 'gpu-fb-total'
	| 'gpu-inventory'
	| 'vgpu-memory-limit'
	| 'vgpu-memory-used'
	| 'host-gpu-fb-used'
	| 'host-gpu-fb-total'
	| 'host-gpu-count'
	| 'gpu-xid-total'
	| 'gpu-xid-by-gpu'
	| 'ceph-total-bytes'
	| 'gpu-allocated-memory'
	| 'gpu-allocated-cores'
	| 'gpu-shared-count';

/** Values for the one repeatable parameter a shared query takes, if any. */
export type SharedParams = { uuid?: string[]; hostname?: string[] };

export interface SharedMetrics {
	instant(name: SharedQueryName, params?: SharedParams, time?: Date): Promise<QueryResult>;
	range(
		name: SharedQueryName,
		params: SharedParams,
		start: Date,
		end: Date,
		step: number
	): Promise<QueryResult>;
}

/**
 * Shared scope: cluster-wide numbers that name no workload — per GPU card, per
 * host, or a total — for Workspace members and cluster viewers alike. The
 * server holds the PromQL; this sends a name and parameters. `namespace` is the
 * Workspace's and only proves membership, so an admin's "all namespaces" choice
 * does not change it; it is left out when the Workspace has none, and then only
 * cluster viewers get an answer. Failures reject with the server's message.
 */
export function sharedMetrics(cluster: string, namespace: string, origin = ''): SharedMetrics {
	async function get(name: SharedQueryName, search: URLSearchParams): Promise<QueryResult> {
		if (namespace) search.set('namespace', namespace);
		const response = await fetch(`${origin}/proxy/${cluster}/prometheus-shared/${name}?${search}`, {
			headers: PROXY_HEADERS
		});
		const body = (await response.json().catch(() => null)) as {
			status?: string;
			data?: object;
			error?: string;
		} | null;
		if (!response.ok || body?.status !== 'success' || !body.data) {
			throw new Error(`${name}: ${body?.error ?? `HTTP ${response.status}`}`);
		}
		return QueryResult.fromJSON(body.data);
	}

	function searchFor(params: SharedParams = {}): URLSearchParams {
		const search = new URLSearchParams();
		for (const uuid of params.uuid ?? []) search.append('uuid', uuid);
		for (const hostname of params.hostname ?? []) search.append('hostname', hostname);
		return search;
	}

	const seconds = (date: Date) => String(date.getTime() / 1000);

	return {
		instant(name, params, time) {
			const search = searchFor(params);
			if (time) search.set('time', seconds(time));
			return get(name, search);
		},
		range(name, params, start, end, step) {
			const search = searchFor(params);
			search.set('start', seconds(start));
			search.set('end', seconds(end));
			search.set('step', String(step));
			return get(name, search);
		}
	};
}

/** Escape a value for use inside PromQL double-quoted string literals (e.g. `namespace="..."`). */
export function escapePromqlStringLiteral(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/**
 * `{namespace="<ns>"}`, or nothing for an admin's "all namespaces" (the empty
 * choice): namespace="" would match only series without the label. At
 * namespace scope the server pins the tenant's namespace either way.
 */
export function namespaceSelector(namespace: string): string {
	return namespace ? `{namespace="${escapePromqlStringLiteral(namespace)}"}` : '';
}

/**
 * Restrict a per-pod KSM selector to non-terminated pods — the set `kubectl describe node`
 * counts. KSM keeps emitting requests/limits for Succeeded/Failed pods until the object is
 * deleted, so finished Jobs otherwise pile up and inflate every sum.
 *
 * Append to a selector: `kube_pod_container_resource_limits{...} ${LIVE_PODS}`.
 */
export const LIVE_PODS =
	'and on (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1)';

/**
 * Drop the containers that *do* declare a limit for `resource`, leaving the uncapped ones.
 * Counting what survives is the only way to tell a sum of limits from a ceiling: a container
 * with no limit contributes nothing to the sum, so a mostly-uncapped scope reports a small
 * number that reads like a tight bound.
 *
 * Matches on `container` as well as the pod, so a pod that caps some containers and not
 * others keeps only the uncapped ones. Append to a per-container selector:
 * `kube_pod_container_info ${LIVE_PODS} ${withoutLimit('memory')}`.
 */
export function withoutLimit(resource: string): string {
	return `unless on (namespace, pod, container) kube_pod_container_resource_limits{resource="${resource}"}`;
}

/**
 * Identity prefix for standalone models — vLLM deployed directly, without the managed
 * serving stack. Such pods carry no `llm_inference_service` label, so they are keyed by
 * `model_name` instead. `:` can't appear in a managed model's `llm_inference_service`
 * value (a DNS-1123 name), so this prefix can never collide with a managed model's id.
 */
const STANDALONE_ID_PREFIX = 'standalone:';

/** Build the selected-model token for a standalone model (matched later by `model_name`). */
export function encodeStandaloneModelId(modelName: string): string {
	return `${STANDALONE_ID_PREFIX}${modelName}`;
}

export type VllmModelIdentity = {
	/** Stable token to pass as `selectedModel` (drives the detail-panel selector). */
	id: string;
	/** Human-friendly display name. */
	label: string;
	/** Tag shown next to the label; set only for standalone models. */
	badge?: string;
};

/**
 * Derive a model's identity from a metric's labels. Managed models are keyed by
 * `llm_inference_service`; standalone models (deployed without it) fall back to
 * their `model_name`, encoded so the detail panels can still scope their queries.
 */
export function vllmModelIdentityFromLabels(labels: Record<string, string>): VllmModelIdentity {
	const service = labels.llm_inference_service;
	if (service) return { id: service, label: service };
	const modelName = labels.model_name ?? '';
	return {
		id: encodeStandaloneModelId(modelName),
		label: modelName || '(unknown)',
		badge: m.standalone()
	};
}

/**
 * Collapse rows that share an `id` into one, ordered by descending merged value.
 *
 * The top-N queries group `by(llm_inference_service, model_name)`, so a single model `id` can
 * appear in several rows — one managed service serving multiple `model_name`s (e.g. LoRA adapters),
 * or two standalone models that share a `model_name` across namespaces. Rendering those as-is would
 * crash the keyed `{#each}` (duplicate keys) and mis-state the metric, so callers merge them here
 * with the reducer matching their query's aggregation: `(a, b) => a + b` for additive rates
 * (throughput), `Math.max` for gauges/quantiles (KV pressure, p99 latency).
 */
export function mergeVllmRowsById<T extends VllmModelIdentity & { value: number }>(
	rows: T[],
	combine: (a: number, b: number) => number
): T[] {
	const byId = new Map<string, T>();
	for (const row of rows) {
		const prev = byId.get(row.id);
		if (prev) prev.value = combine(prev.value, row.value);
		else byId.set(row.id, { ...row });
	}
	return [...byId.values()].sort((a, b) => b.value - a.value);
}

/**
 * Label selector for vLLM dashboard metrics: namespace, or namespace + model identity.
 * `selectedModel === '.*'` means all models in the namespace (namespace filter only).
 * A managed model is matched by `llm_inference_service`; a standalone model (token built
 * via {@link encodeStandaloneModelId}) is matched by an empty `llm_inference_service`
 * plus its `model_name`, since those pods never carry that label.
 */
function vllmMetricsLabelSelector(
	namespace: string | undefined,
	selectedModel: string | undefined
): string {
	const ns = (namespace ?? '').trim();
	const sm = selectedModel ?? '.*';
	const parts: string[] = [];
	if (ns) parts.push(`namespace="${escapePromqlStringLiteral(ns)}"`);
	if (sm !== '.*') {
		if (sm.startsWith(STANDALONE_ID_PREFIX)) {
			const mnEsc = escapePromqlStringLiteral(sm.slice(STANDALONE_ID_PREFIX.length));
			parts.push(`llm_inference_service=""`, `model_name="${mnEsc}"`);
		} else {
			parts.push(`llm_inference_service="${escapePromqlStringLiteral(sm)}"`);
		}
	}
	return parts.join(',');
}

/** Wrap a vLLM metric name with `{ ... }` selector (empty selector → `{}`). */
export function vllmMetricWithSelector(
	metric: string,
	namespace: string | undefined,
	selectedModel: string | undefined
): string {
	const sel = vllmMetricsLabelSelector(namespace, selectedModel);
	return sel ? `${metric}{${sel}}` : `${metric}{}`;
}

/**
 * Compute a query step (in seconds) that keeps the total data-point count
 * safely below the Prometheus 11 000-point-per-series limit.
 *
 * For short ranges the returned step equals {@link minStep} so chart
 * resolution stays unchanged; for longer ranges it scales up automatically.
 *
 * @param startMs  Range start in epoch milliseconds.
 * @param endMs    Range end   in epoch milliseconds.
 * @param minStep    Minimum step in seconds (default 120 = 2 min).
 * @param maxPoints  Target upper bound on samples per series (default 10 000).
 */
export function computeStep(
	startMs: number,
	endMs: number,
	minStep = 120,
	maxPoints = 10_000
): number {
	const rangeSeconds = (endMs - startMs) / 1000;
	return Math.max(minStep, Math.ceil(rangeSeconds / maxPoints));
}

/** Convert (start, end) into a PromQL range literal like "1h" / "30m". */
export function rangeLiteralFromWindow(startMs: number, endMs: number): string {
	const secs = Math.max(60, Math.floor((endMs - startMs) / 1000));
	if (secs % 3600 === 0) return `${secs / 3600}h`;
	if (secs % 60 === 0) return `${secs / 60}m`;
	return `${secs}s`;
}

/**
 * Window-vs-window trend ratio, e.g. 0.05 = +5%.
 * Computes `(avg(window) - avg(prev window)) / avg(prev window)` server-side
 * via a single instant query, so it's stable against single-sample jitter.
 */
export async function fetchTrendPct(
	client: PrometheusDriver,
	inner: string,
	range: string
): Promise<number> {
	const query =
		`(avg_over_time((${inner})[${range}:]) - avg_over_time((${inner})[${range}:] offset ${range}))` +
		` / avg_over_time((${inner})[${range}:] offset ${range})`;
	try {
		const response = await client.instantQuery(query);
		const raw = response.result[0]?.value?.value;
		const num = Number(raw);
		return Number.isFinite(num) ? num : 0;
	} catch {
		return 0;
	}
}

export type ThresholdLevel = 'green' | 'orange' | 'red';

/**
 * Classify a value into a 3-step health level.
 * - `lower-is-better`: ≤green → green, ≤orange → orange, else red.
 * - `higher-is-better`: ≥green → green, ≥orange → orange, else red.
 */
export function classifyThreshold(
	value: number,
	thresholds: { green: number; orange: number },
	direction: 'lower-is-better' | 'higher-is-better' = 'lower-is-better'
): ThresholdLevel {
	if (direction === 'lower-is-better') {
		if (value <= thresholds.green) return 'green';
		if (value <= thresholds.orange) return 'orange';
		return 'red';
	}
	if (value >= thresholds.green) return 'green';
	if (value >= thresholds.orange) return 'orange';
	return 'red';
}

/** Tailwind class fragments per threshold level. Compose at the call site. */
export function thresholdClasses(level: ThresholdLevel): {
	text: string;
	border: string;
	bg: string;
} {
	switch (level) {
		case 'green':
			return { text: 'text-chart-2', border: '', bg: '' };
		case 'orange':
			return { text: 'text-chart-1', border: 'border-chart-1', bg: '' };
		case 'red':
			return { text: 'text-destructive', border: 'border-destructive', bg: 'bg-destructive/5' };
	}
}

/**
 * Chart CSS variable matching {@link thresholdClasses}' text color, so a KPI card's
 * sparkline can be tinted by the same health level as its big number.
 * Mirrors the text mapping: green → chart-2, orange → chart-1, red → destructive.
 */
export function thresholdChartColor(level: ThresholdLevel): string {
	switch (level) {
		case 'green':
			return 'var(--chart-2)';
		case 'orange':
			return 'var(--chart-1)';
		case 'red':
			return 'var(--destructive)';
	}
}

export type DataPoint = Record<string, Date | number>;

/**
 * Why a panel has nothing to draw. `absent` means the metric family produced no series
 * at all (nothing deployed, or not being scraped); `idle` means the series exist but the
 * workload saw no requests in the window. Collapsing both into "no data" hides a working
 * deployment behind the same message as a broken one.
 */
export type ActivityState = 'absent' | 'idle' | 'active';

/**
 * Classify a panel from a probe series — typically `sum(rate(<histogram>_count[5m]))`,
 * which yields no series when the metric is absent and a flat 0 when nothing is served.
 * Ride the probe along in the same combined query so it costs no extra request, then keep
 * it out of the chart data: a constant 0 is a valid data point and would defeat the
 * caller's `length === 0` empty check.
 */
export function probeActivity(points: DataPoint[], key: string): ActivityState {
	let present = false;
	for (const point of points) {
		const value = Number(point[key]);
		if (!Number.isFinite(value)) continue;
		present = true;
		if (value > 0) return 'active';
	}
	return present ? 'idle' : 'absent';
}

const CHART_COLORS = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'];

function getLabelKey(vec: RangeVector): string {
	const labels = vec.metric.labels as Record<string, string>;
	const values = Object.values(labels);
	if (values.length === 0) return 'value';
	// Preserve verbatim for single-label series (histogram `le` values like "1.0"
	// need to survive — they aren't passed to layerchart's path-style accessor).
	if (values.length === 1) return values[0];
	// Multi-label series: pick a clean identifier or escape dots in the joined fallback
	// so layerchart's parsePath doesn't shred IPv4 addresses into nested-property reads.
	if (labels.pod) return labels.pod;
	if (labels.instance) return labels.instance.replace(/\./g, '_');
	return Object.entries(labels)
		.map(([k, v]) => `${k}=${v}`)
		.join(',')
		.replace(/\./g, '_');
}

/**
 * Record one sample under `key` in the flattened per-timestamp map, dropping values that
 * are not finite. `histogram_quantile` over an idle histogram returns NaN (0/0 during
 * interpolation), and NaN is not plottable — keeping it renders an empty chart whose
 * tooltips read "NaN". Dropping it lets callers fall back to their own empty state.
 */
function putSample(
	dateMap: Map<number, DataPoint>,
	key: string,
	sample: RangeVector['values'][number]
) {
	const value = Number(sample.value);
	if (!Number.isFinite(value)) return;
	const time = (sample.time as Date).getTime();
	if (!dateMap.has(time)) dateMap.set(time, { date: sample.time as Date });
	dateMap.get(time)![key] = value;
}

/**
 * Run a single range query that may return multiple labelled series (e.g. `sum by (cpu) ...`).
 * Returns a flat array of DataPoints keyed by label value, sorted by time.
 */
export async function fetchFlattenedRange(
	client: PrometheusDriver,
	query: string,
	start: Date,
	end: Date,
	step: number
): Promise<DataPoint[]> {
	const response = await client.rangeQuery(query, start, end, `${step}s`);
	const vectors = response.result as RangeVector[];
	const dateMap = new Map<number, DataPoint>();
	for (const vector of vectors) {
		const key = getLabelKey(vector);
		for (const sample of vector.values) putSample(dateMap, key, sample);
	}
	return Array.from(dateMap.values()).sort(
		(a, b) => (a.date as Date).getTime() - (b.date as Date).getTime()
	);
}

/**
 * Run multiple named range queries in parallel.
 * Each key in `queries` becomes a series name in the resulting DataPoints.
 */
export async function fetchMultipleFlattenedRange(
	client: PrometheusDriver,
	queries: Record<string, string>,
	start: Date,
	end: Date,
	step: number
): Promise<DataPoint[]> {
	const results = await Promise.all(
		Object.entries(queries).map(async ([name, q]) => {
			const r = await client.rangeQuery(q, start, end, `${step}s`);
			return { name, vectors: r.result as RangeVector[] };
		})
	);
	const dateMap = new Map<number, DataPoint>();
	for (const { name, vectors } of results) {
		for (const vector of vectors) {
			for (const sample of vector.values) putSample(dateMap, name, sample);
		}
	}
	return Array.from(dateMap.values()).sort(
		(a, b) => (a.date as Date).getTime() - (b.date as Date).getTime()
	);
}

/**
 * Tag every series produced by `expr` with `__series__="<name>"` so it can be
 * round-tripped through a unioned (`or`) PromQL query and split apart again.
 * Each query must yield a unique tag because PromQL `or` is set-union by label set.
 */
const COMBINED_TAG = '__series__';
function tagForCombine(name: string, expr: string): string {
	return `label_replace((${expr}), "${COMBINED_TAG}", "${name}", "", "")`;
}

/**
 * Run multiple named range queries as a SINGLE HTTP request — wraps each `expr`
 * with `label_replace` to tag it, then joins everything with `or`. Returns a flat
 * array of DataPoints keyed by the query name. Drop-in replacement for
 * `fetchMultipleFlattenedRange` when each query collapses to scalar/few series.
 *
 * Note: errors propagate (one failing sub-query may break the whole combined
 * query); callers should wrap in try/catch as they would for any other query.
 */
export async function fetchCombinedFlattenedRange(
	client: PrometheusDriver,
	queries: Record<string, string>,
	start: Date,
	end: Date,
	step: number
): Promise<DataPoint[]> {
	const combined = Object.entries(queries)
		.map(([name, q]) => tagForCombine(name, q))
		.join(' or ');
	const response = await client.rangeQuery(combined, start, end, `${step}s`);
	const vectors = response.result as RangeVector[];
	const dateMap = new Map<number, DataPoint>();
	for (const vector of vectors) {
		const name = (vector.metric.labels as Record<string, string>)[COMBINED_TAG];
		if (!name) continue;
		for (const sample of vector.values) putSample(dateMap, name, sample);
	}
	return Array.from(dateMap.values()).sort(
		(a, b) => (a.date as Date).getTime() - (b.date as Date).getTime()
	);
}

/**
 * Run multiple named instant queries as a SINGLE HTTP request.
 * Returns a record mapping each query name to its InstantVector list (after the
 * `__series__` tag has been stripped, so callers see the original label sets),
 * or null when the request failed, so callers can show "unknown" rather than 0.
 */
export async function fetchCombinedInstantOrNull(
	client: PrometheusDriver,
	queries: Record<string, string>
): Promise<Record<string, InstantVector[]> | null> {
	const result: Record<string, InstantVector[]> = {};
	for (const name of Object.keys(queries)) result[name] = [];
	const combined = Object.entries(queries)
		.map(([name, q]) => tagForCombine(name, q))
		.join(' or ');
	try {
		const response = await client.instantQuery(combined);
		for (const vector of response.result as InstantVector[]) {
			const labels = vector.metric.labels as Record<string, string>;
			const name = labels[COMBINED_TAG];
			if (!name || !(name in result)) continue;
			const { [COMBINED_TAG]: _omit, ...rest } = labels;
			void _omit;
			vector.metric.labels = rest;
			result[name].push(vector);
		}
	} catch (error) {
		console.warn('Failed to run combined instant query:', error);
		return null;
	}
	return result;
}

/**
 * {@link fetchCombinedInstantOrNull}, with every named slot set to `[]` on
 * error so callers can deconstruct without needing a try/catch per query —
 * matching the lenient `instantNumber` / `instantPerPod` pattern used in the
 * dashboard.
 */
export async function fetchCombinedInstant(
	client: PrometheusDriver,
	queries: Record<string, string>
): Promise<Record<string, InstantVector[]>> {
	const result = await fetchCombinedInstantOrNull(client, queries);
	return result ?? Object.fromEntries(Object.keys(queries).map((name) => [name, []]));
}

/**
 * Label selector scoping DCGM (GPU exporter) series to one Kubernetes node. DCGM's
 * `hostname` label equals the K8s node name (as the model dashboard's GPU panels also assume).
 * Exact match, not regex: node names can contain dots and would otherwise cross-match.
 */
export function dcgmNodeSelector(nodeName: string): string {
	return `hostname="${escapePromqlStringLiteral(nodeName)}"`;
}

/**
 * Physical frame buffer per GPU card, in bytes (DCGM reports MiB). The honest denominator:
 * HAMi's `hami_gpu_memory_limit_bytes` is the scheduler's pool, which `deviceMemoryScaling`
 * can inflate past the card.
 */
export const DCGM_GPU_MEMORY_TOTAL_BYTES =
	'(DCGM_FI_DEV_FB_FREE + DCGM_FI_DEV_FB_RESERVED + DCGM_FI_DEV_FB_USED) * (1024 * 1024)';

/**
 * Frame buffer actually consumed by workloads, in bytes. Excludes `DCGM_FI_DEV_FB_RESERVED`,
 * the driver's own allocation (~457 MiB on an RTX 4000 Ada). HAMi's
 * `hami_host_gpu_memory_used_bytes` is total−free and includes it, so an idle card reads as a
 * few percent used forever.
 */
export const DCGM_GPU_MEMORY_USED_BYTES = 'DCGM_FI_DEV_FB_USED * (1024 * 1024)';

const DCGM_CARD_LABELS = 'hostname, UUID, modelName, device, gpu';

/**
 * One series per physical card from a DCGM frame-buffer expression. DCGM can report a card's UUID
 * more than once: a second dcgm-exporter scrape repeats each series (`max` folds the copies), and
 * a card in MIG mode has one series per GPU instance (`sum` adds the parts).
 */
export function dcgmMemoryPerCard(expr: string): string {
	return `sum by (${DCGM_CARD_LABELS}) (max by (${DCGM_CARD_LABELS}, GPU_I_ID) (${expr}))`;
}

/** `metric{...}` from the matchers that are set. */
function dcgmSeries(metric: string, ...matchers: (string | undefined)[]): string {
	const set = matchers.filter(Boolean).join(',');
	return set ? `${metric}{${set}}` : metric;
}

/** {@link DCGM_GPU_MEMORY_TOTAL_BYTES} with a selector on each of its three series. */
function dcgmFrameBufferBytes(...matchers: (string | undefined)[]): string {
	const fb = (part: string) => dcgmSeries(`DCGM_FI_DEV_FB_${part}`, ...matchers);
	return `(${fb('FREE')} + ${fb('RESERVED')} + ${fb('USED')}) * (1024 * 1024)`;
}

/** A GPU instance series carries `GPU_I_ID`; a whole card's does not. */
const MIG_INSTANCE = 'GPU_I_ID!=""';
const WHOLE_CARD = 'GPU_I_ID=""';

/** Frame buffer in use per card, in bytes: a MIG card's instances added up. */
export function dcgmUsedPerCard(selector?: string): string {
	return dcgmMemoryPerCard(`${dcgmSeries('DCGM_FI_DEV_FB_USED', selector)} * (1024 * 1024)`);
}

/**
 * Physical frame buffer per card, in bytes, one series per card. `selector` scopes the DCGM
 * series (see {@link dcgmNodeSelector}).
 *
 * A card in MIG mode reports only the GPU instances that exist: DCGM has no series for the card
 * itself, and its instances add up to less than the card until all of it is carved. Such a card
 * takes HAMi's `hami_gpu_memory_limit_bytes`, the only series that still names the whole card
 * (dynamic MIG is HAMi's, so it is there). `deviceMemoryScaling` can inflate that number, which
 * is why every other card keeps DCGM's own total; without HAMi a MIG card falls back to the sum
 * of its instances.
 */
export function dcgmCapacityPerCard(selector?: string): string {
	const reported = dcgmMemoryPerCard(dcgmFrameBufferBytes(selector));
	const carved = `count by (UUID) (${dcgmSeries('DCGM_FI_DEV_FB_USED', MIG_INSTANCE, selector)})`;
	const limit =
		'max by (UUID) (label_replace(hami_gpu_memory_limit_bytes, "UUID", "$1", "device_uuid", "(.+)"))';
	return (
		`((${reported}) * 0 + on (UUID) group_left () (${limit} and on (UUID) ${carved})` +
		` or ${reported})`
	);
}

/**
 * GPU utilization per card, in percent, one series per card.
 *
 * DCGM has no `DCGM_FI_DEV_GPU_UTIL` for a card in MIG mode; what it has is the share of time
 * each GPU instance's engine was busy (`DCGM_FI_PROF_GR_ENGINE_ACTIVE`, 0 to 1). A MIG card reads
 * as its instances weighted by their memory over the whole card, so the part not carved out
 * counts as idle. Memory stands in for compute slices, which PromQL cannot read from the profile
 * name: close, not exact (a `3g.135gb` instance is 3/7 of the compute and half the memory).
 */
export function dcgmUtilizationPerCard(selector?: string): string {
	const whole = `max by (${DCGM_CARD_LABELS}) (${dcgmSeries('DCGM_FI_DEV_GPU_UTIL', WHOLE_CARD, selector)})`;
	const perInstance = (expr: string) => `max by (${DCGM_CARD_LABELS}, GPU_I_ID) (${expr})`;
	const active = (matcher: string) =>
		`100 * ${dcgmSeries('DCGM_FI_PROF_GR_ENGINE_ACTIVE', matcher, selector)}`;
	const carved =
		`sum by (${DCGM_CARD_LABELS}) (${perInstance(active(MIG_INSTANCE))}` +
		` * ${perInstance(dcgmFrameBufferBytes(MIG_INSTANCE, selector))})` +
		` / ${dcgmCapacityPerCard(selector)}`;
	// A card in MIG mode with nothing carved yet: no utilization series and no instance either.
	const uncarved = `max by (${DCGM_CARD_LABELS}) (${active(WHOLE_CARD)})`;
	return `(${whole} or ${carved} or ${uncarved})`;
}

/** GPU utilization of each GPU instance of a MIG card, in percent, keyed by `UUID` and `GPU_I_ID`. */
export function dcgmUtilizationPerInstance(selector?: string): string {
	return `max by (UUID, GPU_I_ID) (100 * ${dcgmSeries('DCGM_FI_PROF_GR_ENGINE_ACTIVE', MIG_INSTANCE, selector)})`;
}

/** Frame buffer in use on each GPU instance of a MIG card, in bytes, keyed like the above. */
export function dcgmUsedPerInstance(selector?: string): string {
	return `max by (UUID, GPU_I_ID) (${dcgmSeries('DCGM_FI_DEV_FB_USED', MIG_INSTANCE, selector)} * (1024 * 1024))`;
}

/**
 * TopoLVM device class backing the AI100 drive. `lvmd.deviceClasses` is a list, so queries name
 * the class explicitly rather than summing whatever else is configured.
 */
export const AIDAPTIV_CACHE_DEVICE_CLASS = 'aidaptiv';

/** Device classes are wiring, not product names — spell out the ones we ship. */
const DEVICE_CLASS_LABELS: Record<string, string> = {
	[AIDAPTIV_CACHE_DEVICE_CLASS]: 'aiDAPTIVCache'
};

export function deviceClassLabel(deviceClass: string): string {
	return DEVICE_CLASS_LABELS[deviceClass] ?? deviceClass;
}

/**
 * The AI100's block device as node_exporter sees it, matched on the drive model rather than a
 * device name: `nvme0n1` is not stable across machines, and the same node carries system SATA
 * SSDs and Ceph RBDs whose traffic must not be counted. TopoLVM's own series carry no device
 * label, so the model string is the only link to the hardware under the volume group.
 */
const AI100_DISK_INFO = 'node_disk_info{model=~"(?i).*ai100.*"}';

/**
 * Per-second rate of a node_exporter disk counter, restricted to AI100 drives. `and on(...)`
 * filters rather than joins, so the result keeps the counter's labels and doesn't depend on what
 * `node_disk_info` is worth.
 */
export function ai100DiskRate(counter: string, range = '5m'): string {
	return `rate(${counter}[${range}]) and on(instance, device) ${AI100_DISK_INFO}`;
}

/**
 * The same rate, summed per Kubernetes node and relabelled onto `node`. node_exporter keys its
 * series by `instance` (an IP:port), so nothing it exports lines up with kube-state-metrics on
 * its own; `node_uname_info` carries the only mapping between the two.
 */
export function ai100DiskRateByNode(counter: string, range = '5m'): string {
	return (
		`label_replace(sum by (nodename) (` +
		`(${ai100DiskRate(counter, range)}) * on(instance) group_left(nodename) node_uname_info` +
		`), "node", "$1", "nodename", "(.*)")`
	);
}

/**
 * Gap between what the HAMi scheduler booked on a card and what DCGM measures on it.
 *
 * - `unmanaged` — usage above the booking: something escaped HAMi's accounting, e.g. a pod
 *   setting `NVIDIA_VISIBLE_DEVICES=all` or `CUDA_DISABLE_CONTROL=true`.
 * - `idle` — booking far above usage: capacity reserved but unused.
 *
 * Per-card aggregates. DCGM carries no workload labels (its `pod`/`namespace` belong to the
 * exporter), so an escape can be surfaced but never attributed to a pod — and a large idle
 * booking on the same card can mask one. A signal, not an audit.
 */
export type GpuGovernance =
	| { level: 'managed' }
	| { level: 'idle'; bytes: number }
	| { level: 'unmanaged'; bytes: number };

/** Below this an excess is rounding noise: DCGM reports whole MiB, HAMi books whole MB. */
const GPU_UNMANAGED_TOLERANCE_BYTES = 256 * 1024 * 1024;
/** Idle bookings are only worth reporting once they cost about a GiB. */
const GPU_IDLE_TOLERANCE_BYTES = 1024 * 1024 * 1024;

/**
 * Classify one card from its HAMi booking and DCGM usage, both in bytes. Either being absent
 * means the comparison can't be made — no HAMi, or no DCGM — and yields `managed`, so callers
 * render nothing rather than a false finding.
 */
export function classifyGpuGovernance(allocated?: number, used?: number): GpuGovernance {
	if (
		allocated === undefined ||
		used === undefined ||
		!Number.isFinite(allocated) ||
		!Number.isFinite(used)
	) {
		return { level: 'managed' };
	}
	const excess = used - allocated;
	if (excess > GPU_UNMANAGED_TOLERANCE_BYTES) return { level: 'unmanaged', bytes: excess };
	if (-excess > GPU_IDLE_TOLERANCE_BYTES) return { level: 'idle', bytes: -excess };
	return { level: 'managed' };
}

/**
 * Resolve the set of Kubernetes nodes a given vLLM model's pods currently run on.
 *
 * Joins `kube_pod_info` against `vllm:kv_cache_usage_perc` so we only keep pods
 * that belong to `selectedModel`, then returns the distinct `node` label values.
 * Used to scope DCGM/GPU queries (which lack pod-level labels) to the nodes the
 * model actually occupies. Resolves null when the lookup failed, so callers can
 * tell 'unknown' from 'no GPU'.
 */
export async function fetchModelNodes(
	client: PrometheusDriver,
	namespace: string | undefined,
	selectedModel: string
): Promise<string[] | null> {
	const ns = (namespace ?? '').trim();
	const nsSel = ns ? `namespace="${escapePromqlStringLiteral(ns)}"` : '';
	const podInfoSelector = nsSel ? `{${nsSel}}` : '';
	const vllmSelector = vllmMetricWithSelector('vllm:kv_cache_usage_perc', namespace, selectedModel);
	const query =
		`group by(node) (` +
		`kube_pod_info${podInfoSelector}` +
		` * on(namespace, pod) group_left() ` +
		`group by(namespace, pod) (${vllmSelector}))`;
	try {
		const response = await client.instantQuery(query);
		const nodes = new Set<string>();
		for (const v of response.result) {
			const node = (v.metric.labels as Record<string, string>).node;
			if (node) nodes.add(node);
		}
		return Array.from(nodes);
	} catch {
		return null;
	}
}

/** Build layerchart-compatible ChartConfig from DataPoint array. */
export function generateChartConfig(data: DataPoint[]): ChartConfig {
	if (!data.length) return {};
	const keys = Object.keys(data[0]).filter((k) => k !== 'date');
	return Object.fromEntries(
		keys.map((key, i) => [
			key,
			{ label: key, color: `var(--${CHART_COLORS[i % CHART_COLORS.length]})` }
		])
	) as ChartConfig;
}

/** Convert ChartConfig to the `series` array expected by layerchart AreaChart. */
export function getSeries(config: ChartConfig): { key: string; color: string }[] {
	return Object.entries(config).map(([key, value]) => ({
		key,
		color: (value as { color: string }).color
	}));
}
