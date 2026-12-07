/**
 * The labels and annotations the model templates carry: the one place the
 * dashboard names them. It mirrors `library/kserve/template_metadata.py` of
 * the model-templates repository; a key renamed there is renamed here only.
 */

export const TEMPLATE_PREFIX = 'template.phison.com';

/** Prefixes earlier contracts used; read and removed, never written. */
const LEGACY_PREFIXES = ['template.otterscale.io'];

/** The namespace the catalog lives in; the deploy bundle applies it there. */
export const TEMPLATE_NAMESPACE = 'otterscale-system';

function key(name: string): string {
	return `${TEMPLATE_PREFIX}/${name}`;
}

export const TEMPLATE_LABELS = {
	role: key('template-role'),
	model: key('model'),
	workload: key('workload'),
	gpuType: key('gpu-type'),
	gpusPerReplica: key('gpus-per-replica'),
	replicas: key('replicas'),
	kvCacheOffload: key('kv-cache-offload'),
	precisePrefixCacheRouting: key('precise-prefix-cache-routing'),
	vendor: key('vendor')
} as const;

export const TEMPLATE_ANNOTATIONS = {
	// Model entry
	modelName: key('model-name'),
	vendor: key('vendor'),
	description: key('description'),
	// Deployment template
	gpuType: key('gpu-type'),
	vllmVersion: key('vllm-version'),
	maxModelLen: key('max-model-len'),
	concurrency: key('concurrency'),
	gpuUsage: key('gpu-usage'),
	tensorParallelSize: key('tensor-parallel-size'),
	provisional: key('provisional'),
	gpuKvCacheGibibytes: key('gpu-kv-cache-gibibytes'),
	kvOffloadCpuGibibytes: key('kv-offload-cpu-gibibytes'),
	kvOffloadStorageDefaultGibibytes: key('kv-offload-storage-default-gibibytes'),
	kvOffloadStorageMinimumGibibytes: key('kv-offload-storage-minimum-gibibytes'),
	/** The template a configuration was copied from. */
	templateName: key('template-name')
} as const;

export type TemplateRole = 'model' | 'deployment';

type Metadata = {
	name?: string;
	namespace?: string;
	labels?: Record<string, string>;
	annotations?: Record<string, string>;
};

export const modelEntrySelector = `${TEMPLATE_LABELS.role}=model`;

export function deploymentSelector(model: string): string {
	return `${TEMPLATE_LABELS.role}=deployment,${TEMPLATE_LABELS.model}=${model}`;
}

/** Whether a label or annotation key belongs to the template contract, current or earlier. */
export function isTemplateKey(name: string): boolean {
	const prefix = name.split('/', 1)[0];
	return name.includes('/') && (prefix === TEMPLATE_PREFIX || LEGACY_PREFIXES.includes(prefix));
}

/** The catalog role of an object, read under every prefix the contract has had. */
export function templateRole(object: { metadata?: Metadata } | undefined): string | undefined {
	const labels = object?.metadata?.labels ?? {};
	for (const prefix of [TEMPLATE_PREFIX, ...LEGACY_PREFIXES]) {
		const role = labels[`${prefix}/template-role`];
		if (role) return role;
	}
	return undefined;
}

/** The entries of a label or annotation map that are not the template contract's. */
export function withoutTemplateKeys(
	entries: Record<string, string> | undefined
): Record<string, string> {
	return Object.fromEntries(Object.entries(entries ?? {}).filter(([name]) => !isTemplateKey(name)));
}

/**
 * The labels and annotations of a configuration or service made from a
 * template. The catalog's own keys describe the template for the picker and
 * change with the contract, so they stay in the catalog; the copy records
 * only which template it came from. `current` is the object being replaced,
 * whose foreign keys are kept and whose template keys, of any contract, are
 * dropped.
 */
export function copiedMetadata(
	template: { metadata?: Metadata },
	current?: { metadata?: Metadata }
): { labels: Record<string, string>; annotations: Record<string, string> } {
	const name = template.metadata?.name;
	return {
		labels: {
			...withoutTemplateKeys(current?.metadata?.labels),
			...withoutTemplateKeys(template.metadata?.labels)
		},
		annotations: {
			...withoutTemplateKeys(current?.metadata?.annotations),
			...withoutTemplateKeys(template.metadata?.annotations),
			...(name ? { [TEMPLATE_ANNOTATIONS.templateName]: name } : {})
		}
	};
}
