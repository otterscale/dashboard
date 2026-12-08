import { TEMPLATE_ANNOTATIONS, TEMPLATE_LABELS } from './contract';

export type ModelTemplateObject = {
	metadata?: {
		name?: string;
		namespace?: string;
		labels?: Record<string, string>;
		annotations?: Record<string, string>;
	};
	spec?: {
		model?: { name?: string; uri?: string };
		replicas?: number;
		template?: {
			containers?: {
				name?: string;
				resources?: {
					requests?: Record<string, string | number>;
					limits?: Record<string, string | number>;
				};
			}[];
			volumes?: {
				name?: string;
				ephemeral?: {
					volumeClaimTemplate?: {
						spec?: { resources?: { requests?: { storage?: string | number } } };
					};
				};
			}[];
		};
	};
};

export interface TemplateDetails {
	maxModelLen: number | null;
	concurrency: number | null;
	provisional: boolean;
	vllmVersion: string | null;
	tensorParallelSize: number | null;
	gpuUsage: string | null;
	gpuKvCacheGibibytes: number | null;
	kvOffloadCpuGibibytes: number | null;
	kvOffloadStorageDefaultGibibytes: number | null;
	kvOffloadStorageMinimumGibibytes: number | null;
}

export interface ModelTemplate {
	name: string;
	namespace: string;
	object: ModelTemplateObject;
	workload: string;
	gpu: string;
	gpus: string;
	replicas: string;
	kvOffload: string;
	routing: string;
	details: TemplateDetails;
}

export type TemplateDict = Record<
	string, // workload
	Record<
		string, // gpu type
		Record<
			string, // gpus per replica
			Record<
				string, // replicas
				Record<
					string, // kv cache offload
					Record<string, ModelTemplate[]> // precise prefix cache routing
				>
			>
		>
	>
>;

export interface Selection {
	workload: string;
	gpu: string;
	gpus: string;
	replicas: string;
	kvOffload: string;
	routing: string;
}

function annotationNumber(object: ModelTemplateObject, key: string): number | null {
	const raw = object.metadata?.annotations?.[key];
	if (raw === undefined || raw.trim() === '') return null;
	const value = Number(raw);
	return Number.isFinite(value) ? value : null;
}

function readDetails(object: ModelTemplateObject): TemplateDetails {
	const annotations = object.metadata?.annotations ?? {};
	return {
		maxModelLen: annotationNumber(object, TEMPLATE_ANNOTATIONS.maxModelLen),
		concurrency: annotationNumber(object, TEMPLATE_ANNOTATIONS.concurrency),
		provisional: annotations[TEMPLATE_ANNOTATIONS.provisional] === 'true',
		vllmVersion: annotations[TEMPLATE_ANNOTATIONS.vllmVersion]?.trim() || null,
		tensorParallelSize: annotationNumber(object, TEMPLATE_ANNOTATIONS.tensorParallelSize),
		gpuUsage: annotations[TEMPLATE_ANNOTATIONS.gpuUsage]?.trim() || null,
		gpuKvCacheGibibytes: annotationNumber(object, TEMPLATE_ANNOTATIONS.gpuKvCacheGibibytes),
		kvOffloadCpuGibibytes: annotationNumber(object, TEMPLATE_ANNOTATIONS.kvOffloadCpuGibibytes),
		kvOffloadStorageDefaultGibibytes: annotationNumber(
			object,
			TEMPLATE_ANNOTATIONS.kvOffloadStorageDefaultGibibytes
		),
		kvOffloadStorageMinimumGibibytes: annotationNumber(
			object,
			TEMPLATE_ANNOTATIONS.kvOffloadStorageMinimumGibibytes
		)
	};
}

export function buildTemplateDict(templates: ModelTemplateObject[]): TemplateDict {
	const dict: TemplateDict = {};
	for (const object of templates) {
		const labels = object.metadata?.labels ?? {};
		const workload = labels[TEMPLATE_LABELS.workload];
		const gpu = labels[TEMPLATE_LABELS.gpuType];
		const gpus = labels[TEMPLATE_LABELS.gpusPerReplica];
		// Replicas are chosen when deploying; the label only says what the template was measured at.
		const replicas = labels[TEMPLATE_LABELS.replicas] ?? String(object.spec?.replicas ?? 1);
		const kvOffload = labels[TEMPLATE_LABELS.kvCacheOffload];
		const routing = labels[TEMPLATE_LABELS.precisePrefixCacheRouting] ?? 'false';
		if (!workload || !gpu || !gpus || !replicas || !kvOffload) continue;
		const template: ModelTemplate = {
			name: object.metadata?.name ?? '',
			namespace: object.metadata?.namespace ?? '',
			object,
			workload,
			gpu,
			gpus,
			replicas,
			kvOffload,
			routing,
			details: readDetails(object)
		};
		((((((dict[workload] ??= {})[gpu] ??= {})[gpus] ??= {})[replicas] ??= {})[kvOffload] ??= {})[
			routing
		] ??= []).push(template);
	}
	for (const byGpu of Object.values(dict))
		for (const byGpus of Object.values(byGpu))
			for (const byReplicas of Object.values(byGpus))
				for (const byOffload of Object.values(byReplicas))
					for (const byRouting of Object.values(byOffload))
						for (const bucket of Object.values(byRouting))
							bucket.sort((a, b) => a.name.localeCompare(b.name));
	return dict;
}

/**
 * Copy for the workloads the templates are known to publish. The workload set
 * is the template repository's to change, so a workload missing here still
 * shows, under a label made from its name and without a description.
 */
const WORKLOAD_INFO: Record<string, { label: string; description: string }> = {
	chat: {
		label: 'Chat',
		description: 'Short chat and tool-calling conversations, many at a time.'
	},
	retrieval: {
		label: 'Retrieval',
		description: 'RAG chat: short prompts over retrieved chunks, many concurrent users.'
	},
	document: {
		label: 'Document',
		description: 'Whole documents in one prompt, a few at a time.'
	},
	agent: {
		label: 'Agent',
		description: 'Long tool-using sessions with a large accumulated context.'
	},
	'coding-agent': {
		label: 'Coding agent',
		description: 'Coding agent sessions that carry a large part of a codebase.'
	},
	uncapped: {
		label: 'Uncapped',
		description: "The model's whole native context, for the longest sessions."
	}
};

export function workloadLabel(workload: string): string {
	const known = WORKLOAD_INFO[workload]?.label;
	if (known) return known;
	const words = workload.replace(/[-_]+/g, ' ').trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

export function workloadDescription(workload: string): string {
	return WORKLOAD_INFO[workload]?.description ?? '';
}

/** The distinct context lengths of a workload's templates, shortest first. */
export function workloadContextLengths(dict: TemplateDict, workload: string): number[] {
	const lengths = new Set<number>();
	for (const byGpus of Object.values(dict[workload] ?? {}))
		for (const byReplicas of Object.values(byGpus))
			for (const byOffload of Object.values(byReplicas))
				for (const byRouting of Object.values(byOffload))
					for (const bucket of Object.values(byRouting))
						for (const template of bucket)
							if (template.details.maxModelLen !== null) lengths.add(template.details.maxModelLen);
	return [...lengths].sort((a, b) => a - b);
}

/** Workloads by their shortest context length, which the templates state; unknown lengths last. */
export function workloadOptions(dict: TemplateDict): string[] {
	const shortest = new Map(
		Object.keys(dict).map((workload) => [
			workload,
			workloadContextLengths(dict, workload)[0] ?? Infinity
		])
	);
	return Object.keys(dict).sort(
		(a, b) => shortest.get(a)! - shortest.get(b)! || a.localeCompare(b)
	);
}

export function gpuOptions(dict: TemplateDict, workload: string): string[] {
	return Object.keys(dict[workload] ?? {}).sort();
}

const WORD_FRACTIONS: Record<string, { numerator: number; denominator: number }> = {
	'one-half': { numerator: 1, denominator: 2 },
	'one-third': { numerator: 1, denominator: 3 },
	'one-quarter': { numerator: 1, denominator: 4 },
	'one-eighth': { numerator: 1, denominator: 8 },
	'two-thirds': { numerator: 2, denominator: 3 },
	'three-quarters': { numerator: 3, denominator: 4 }
};

export function parseGpuAmount(
	value: string | undefined
): { numerator: number; denominator: number } | null {
	const trimmed = value?.trim();
	if (!trimmed) return null;
	const word = WORD_FRACTIONS[trimmed];
	if (word) return word;
	const match = trimmed.match(/^(\d+)(?:(?:-?of-?|\/)(\d+))?$/);
	if (!match) return null;
	const numerator = Number(match[1]);
	const denominator = Number(match[2] ?? 1);
	if (numerator < 1 || denominator < 1) return null;
	return { numerator, denominator };
}

function gpuAmountValue(value: string): number | null {
	const parsed = parseGpuAmount(value);
	if (parsed) return parsed.numerator / parsed.denominator;
	const numeric = Number(value);
	return Number.isFinite(numeric) ? numeric : null;
}

export function gpuAmountLabel(value: string): string {
	const parsed = parseGpuAmount(value);
	if (!parsed) return value;
	return parsed.denominator === 1
		? String(parsed.numerator)
		: `${parsed.numerator}/${parsed.denominator}`;
}

function compareGpuAmounts(a: string, b: string): number {
	const valueA = gpuAmountValue(a);
	const valueB = gpuAmountValue(b);
	if (valueA !== null && valueB !== null) return valueA - valueB || a.localeCompare(b);
	if (valueA !== null) return -1;
	if (valueB !== null) return 1;
	return a.localeCompare(b);
}

export function gpuProductLabel(dict: TemplateDict, workload: string, gpu: string): string {
	for (const byReplicas of Object.values(dict[workload]?.[gpu] ?? {}))
		for (const byOffload of Object.values(byReplicas))
			for (const byRouting of Object.values(byOffload))
				for (const bucket of Object.values(byRouting))
					for (const template of bucket) {
						const product =
							template.object.metadata?.annotations?.[TEMPLATE_ANNOTATIONS.gpuType]?.trim();
						if (product) return product;
					}
	return gpu;
}

export function gpusOptions(dict: TemplateDict, workload: string, gpu: string): string[] {
	return Object.keys(dict[workload]?.[gpu] ?? {}).sort(compareGpuAmounts);
}

/** The GPUs the replicas of one deployment may take together: one node's worth. */
export const REPLICA_GPU_BUDGET = 8;

/** The most replicas one deployment offers, however small its GPU share. */
export const MAX_REPLICAS = 3;

/**
 * Replica counts for a GPU share: 1 up to the budget divided by the share, rounded down so
 * the replicas never take more than the budget, and at most MAX_REPLICAS. A share larger than
 * the budget still offers one replica. Throughput grows by adding replicas of the measured
 * shape, not by a larger one.
 */
export function replicaCountOptions(gpus: string): string[] {
	if (!gpus.trim()) return [];
	const parsed = parseGpuAmount(gpus);
	const value = gpuAmountValue(gpus);
	const fit = parsed
		? Math.floor((REPLICA_GPU_BUDGET * parsed.denominator) / parsed.numerator)
		: value !== null && value > 0
			? Math.floor(REPLICA_GPU_BUDGET / value + 1e-9)
			: 1;
	const max = Math.min(MAX_REPLICAS, Math.max(1, fit));
	return Array.from({ length: max }, (_, index) => String(index + 1));
}

/**
 * The replicas bucket a template is taken from: the one measured at the chosen count if
 * there is one, otherwise the smallest.
 */
function templateReplicas(
	dict: TemplateDict,
	workload: string,
	gpu: string,
	gpus: string,
	replicas: string
): string {
	const byReplicas = dict[workload]?.[gpu]?.[gpus] ?? {};
	if (byReplicas[replicas]) return replicas;
	return (
		Object.keys(byReplicas).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))[0] ?? ''
	);
}

export function kvOffloadOptions(
	dict: TemplateDict,
	workload: string,
	gpu: string,
	gpus: string,
	replicas: string
): string[] {
	const measured = templateReplicas(dict, workload, gpu, gpus, replicas);
	return Object.keys(dict[workload]?.[gpu]?.[gpus]?.[measured] ?? {}).sort();
}

export function routingOptions(
	dict: TemplateDict,
	workload: string,
	gpu: string,
	gpus: string,
	replicas: string,
	kvOffload: string
): string[] {
	const measured = templateReplicas(dict, workload, gpu, gpus, replicas);
	return Object.keys(dict[workload]?.[gpu]?.[gpus]?.[measured]?.[kvOffload] ?? {}).sort();
}

export function pickTemplate(dict: TemplateDict, selection: Selection): ModelTemplate | undefined {
	const { workload, gpu, gpus, replicas, kvOffload, routing } = selection;
	const measured = templateReplicas(dict, workload, gpu, gpus, replicas);
	return dict[workload]?.[gpu]?.[gpus]?.[measured]?.[kvOffload]?.[routing]?.[0];
}

/** The template with the chosen replica count; the template itself is left untouched. */
export function withReplicas<T extends ModelTemplateObject>(object: T, replicas: string): T {
	const count = Number(replicas);
	if (!Number.isInteger(count) || count < 1) return object;
	return { ...object, spec: { ...object.spec, replicas: count } };
}

export function coerceSelection(dict: TemplateDict, selection: Selection): Selection {
	const workloads = workloadOptions(dict);
	const workload = workloads.includes(selection.workload)
		? selection.workload
		: (workloads[0] ?? '');
	const gpuList = gpuOptions(dict, workload);
	const gpu = gpuList.includes(selection.gpu) ? selection.gpu : (gpuList[0] ?? '');
	const gpusList = gpusOptions(dict, workload, gpu);
	const gpus = gpusList.includes(selection.gpus) ? selection.gpus : (gpusList[0] ?? '');
	const replicasList = replicaCountOptions(gpus);
	const replicas = replicasList.includes(selection.replicas)
		? selection.replicas
		: (replicasList[0] ?? '');
	const kvList = kvOffloadOptions(dict, workload, gpu, gpus, replicas);
	const kvOffload = kvList.includes(selection.kvOffload)
		? selection.kvOffload
		: kvList.includes('false')
			? 'false'
			: (kvList[0] ?? '');
	const routingList = routingOptions(dict, workload, gpu, gpus, replicas, kvOffload);
	const routing = routingList.includes(selection.routing)
		? selection.routing
		: routingList.includes('false')
			? 'false'
			: (routingList[0] ?? '');
	return { workload, gpu, gpus, replicas, kvOffload, routing };
}

export function defaultSelection(dict: TemplateDict): Selection {
	return coerceSelection(dict, {
		workload: '',
		gpu: '',
		gpus: '',
		replicas: '',
		kvOffload: 'false',
		routing: 'false'
	});
}

export interface EntrySummary {
	name: string;
	namespace: string;
	modelName: string;
	vendor: string | null;
	modelUri: string | null;
	description: string | null;
}

export function describeEntry(object: ModelTemplateObject): EntrySummary {
	const name = object.metadata?.name ?? '';
	const annotations = object.metadata?.annotations ?? {};
	return {
		name,
		namespace: object.metadata?.namespace ?? '',
		modelName:
			annotations[TEMPLATE_ANNOTATIONS.modelName]?.trim() ||
			object.spec?.model?.name?.trim() ||
			name,
		vendor: annotations[TEMPLATE_ANNOTATIONS.vendor]?.trim() || null,
		modelUri: object.spec?.model?.uri?.trim() || null,
		description: annotations[TEMPLATE_ANNOTATIONS.description]?.trim() || null
	};
}

export interface TemplateResources {
	cpu: string | null;
	memory: string | null;
	/** The GPU share, e.g. "2 x 1/2 GPU", from the gpu-usage annotation. */
	gpu: string | null;
	/** The VRAM total, e.g. "95.6 GiB", from the gpu-usage annotation. */
	vram: string | null;
	/** The ephemeral volumes' storage, e.g. "2670Gi": the KV cache offload disk. */
	disk: string | null;
}

export function templateResources(object: ModelTemplateObject): TemplateResources {
	const containers = object.spec?.template?.containers ?? [];
	const container = containers.find((entry) => entry.name === 'main') ?? containers[0];
	const requests = container?.resources?.requests ?? {};
	const limits = container?.resources?.limits ?? {};
	const read = (key: string) => {
		const raw = requests[key] ?? limits[key];
		return raw === undefined ? null : String(raw);
	};
	const usage = object.metadata?.annotations?.[TEMPLATE_ANNOTATIONS.gpuUsage]?.trim();
	let gpu: string | null = null;
	let vram: string | null = null;
	if (usage) {
		const match = usage.match(/^(.*?),\s*(.+?)\s*VRAM$/);
		if (match) {
			gpu = match[1].trim();
			vram = match[2].trim();
		} else {
			gpu = usage;
		}
	}
	const storage = (object.spec?.template?.volumes ?? [])
		.map((volume) => volume.ephemeral?.volumeClaimTemplate?.spec?.resources?.requests?.storage)
		.filter((value) => value !== undefined)
		.map(String);
	const offloadStorage = annotationNumber(
		object,
		TEMPLATE_ANNOTATIONS.kvOffloadStorageDefaultGibibytes
	);
	let disk: string | null = null;
	if (storage.length === 1) disk = storage[0];
	else if (storage.length > 1) {
		const bytes = storage.map(parseQuantity);
		disk = bytes.every((value) => value !== null)
			? formatBytes((bytes as number[]).reduce((sum, value) => sum + value, 0))
			: storage.join(' + ');
	} else if (offloadStorage !== null) disk = `${offloadStorage}Gi`;
	return {
		cpu: read('cpu'),
		memory: read('memory'),
		gpu,
		vram,
		disk
	};
}

const QUANTITY_FACTORS: Record<string, number> = {
	'': 1,
	m: 1e-3,
	k: 1e3,
	M: 1e6,
	G: 1e9,
	T: 1e12,
	P: 1e15,
	Ki: 2 ** 10,
	Mi: 2 ** 20,
	Gi: 2 ** 30,
	Ti: 2 ** 40,
	Pi: 2 ** 50
};

/** A Kubernetes quantity ("86m", "907Gi") or a size ("537.2 GiB") as a plain number. */
export function parseQuantity(raw: string | number | null | undefined): number | null {
	if (raw === null || raw === undefined) return null;
	const match = String(raw)
		.trim()
		.match(/^(\d+(?:\.\d+)?|\.\d+)\s*([a-zA-Z]*)$/);
	if (!match) return null;
	const unit = match[2].endsWith('iB') ? match[2].slice(0, -1) : match[2];
	const factor = QUANTITY_FACTORS[unit];
	return factor === undefined ? null : Number(match[1]) * factor;
}

function trimmed(value: number, digits: number): string {
	return String(Number(value.toFixed(digits)));
}

/** Bytes in GiB (TiB from 10 TiB, MiB under 1 GiB), as the templates write VRAM. */
export function formatBytes(bytes: number): string {
	const gibibytes = bytes / 2 ** 30;
	if (gibibytes >= 10 * 1024) return `${trimmed(gibibytes / 1024, 1)} TiB`;
	if (gibibytes >= 1) return `${trimmed(gibibytes, 1)} GiB`;
	return `${trimmed(bytes / 2 ** 20, 1)} MiB`;
}

/** CPU in millicores below one core, in cores from one core up. */
export function formatCores(cores: number): string {
	const rounded = Number(cores.toFixed(3));
	if (rounded < 1) return `${Math.round(rounded * 1000)}m`;
	return `${trimmed(rounded, 2)} ${rounded === 1 ? 'core' : 'cores'}`;
}

export interface ResourceFigure {
	/** All replicas together. */
	total: string;
	/** One replica. */
	perReplica: string;
}

export interface TemplateFootprint {
	vram: ResourceFigure | null;
	cpu: ResourceFigure | null;
	disk: ResourceFigure | null;
	/** One replica's GPU share, e.g. "2 GPUs". */
	gpu: string | null;
}

function scaled(
	perReplica: string | null,
	replicas: number,
	format: (value: number) => string
): ResourceFigure | null {
	if (perReplica === null) return null;
	const value = parseQuantity(perReplica);
	if (value === null) return { total: perReplica, perReplica };
	return { total: format(value * replicas), perReplica: format(value) };
}

/** What a deployment of a template takes, for one replica and for all of them. */
export function templateFootprint(
	object: ModelTemplateObject,
	replicas: number
): TemplateFootprint {
	const resources = templateResources(object);
	const count = Number.isInteger(replicas) && replicas > 0 ? replicas : 1;
	return {
		vram: scaled(resources.vram, count, formatBytes),
		cpu: scaled(resources.cpu, count, formatCores),
		disk: scaled(resources.disk, count, formatBytes),
		gpu: resources.gpu
	};
}

/** The node label carrying the GPU product, in the form of the template's gpu-type label. */
export const NODE_GPU_PRODUCT_LABEL = 'nvidia.com/gpu.product';

/** TopoLVM writes each device class's free space to the node as capacity.topolvm.io/<class>. */
const TOPOLVM_CAPACITY_PREFIX = 'capacity.topolvm.io/';

export type NodeObject = {
	metadata?: {
		name?: string;
		labels?: Record<string, string>;
		annotations?: Record<string, string>;
	};
	status?: { allocatable?: Record<string, string> };
};

export interface NodeCapacity {
	name: string;
	gpuType: string | null;
	/** Allocatable memory in bytes. */
	memory: number | null;
	/** The most free space of one TopoLVM device class, in bytes. */
	disk: number | null;
}

export function nodeCapacity(node: NodeObject): NodeCapacity {
	const free = Object.entries(node.metadata?.annotations ?? {})
		.filter(([key]) => key.startsWith(TOPOLVM_CAPACITY_PREFIX))
		.map(([, value]) => parseQuantity(value))
		.filter((value) => value !== null);
	return {
		name: node.metadata?.name ?? '',
		gpuType: node.metadata?.labels?.[NODE_GPU_PRODUCT_LABEL] ?? null,
		memory: parseQuantity(node.status?.allocatable?.memory),
		disk: free.length > 0 ? Math.max(...free) : null
	};
}

export interface CapacityShortfall {
	resource: 'memory' | 'disk';
	/** "replica": one replica is larger than the largest node; "total": the replicas together outgrow the nodes. */
	scope: 'replica' | 'total';
	required: string;
	available: string;
}

/**
 * Where a deployment of a template would not fit the nodes with its GPU type (all nodes when
 * none carries the GPU label): memory and KV cache disk, per replica against the largest node
 * and in total against all of them. Capacity is what the nodes offer, before other workloads.
 */
/**
 * The templates of the cards the nodes carry, so every card offered has a node to run on.
 * Every template when no node reports a card: the nodes could not be listed, or the cluster
 * labels none, and there is nothing to tell the templates apart by.
 */
export function templatesForNodes(
	templates: ModelTemplateObject[],
	nodes: NodeCapacity[]
): ModelTemplateObject[] {
	const cards = new Set(nodes.map((node) => node.gpuType).filter((card) => card !== null));
	if (cards.size === 0) return templates;
	return templates.filter((template) =>
		cards.has(template.metadata?.labels?.[TEMPLATE_LABELS.gpuType] ?? '')
	);
}

export function capacityShortfalls(
	template: ModelTemplate,
	replicas: number,
	nodes: NodeCapacity[]
): CapacityShortfall[] {
	const matching = nodes.filter((node) => node.gpuType === template.gpu);
	const candidates = matching.length > 0 ? matching : nodes;
	const resources = templateResources(template.object);
	const count = Number.isInteger(replicas) && replicas > 0 ? replicas : 1;
	const shortfalls: CapacityShortfall[] = [];
	for (const resource of ['memory', 'disk'] as const) {
		const perReplica = parseQuantity(resources[resource]);
		const sizes = candidates.map((node) => node[resource]).filter((size) => size !== null);
		if (perReplica === null || sizes.length === 0) continue;
		const largest = Math.max(...sizes);
		const sum = sizes.reduce((total, size) => total + size, 0);
		if (perReplica > largest)
			shortfalls.push({
				resource,
				scope: 'replica',
				required: formatBytes(perReplica),
				available: formatBytes(largest)
			});
		else if (perReplica * count > sum)
			shortfalls.push({
				resource,
				scope: 'total',
				required: formatBytes(perReplica * count),
				available: formatBytes(sum)
			});
	}
	return shortfalls;
}
