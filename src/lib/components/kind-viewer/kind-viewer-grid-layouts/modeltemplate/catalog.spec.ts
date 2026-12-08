import { describe, expect, it } from 'vitest';

import {
	buildTemplateDict,
	capacityShortfalls,
	coerceSelection,
	defaultSelection,
	describeEntry,
	formatBytes,
	formatCores,
	gpuAmountLabel,
	gpuOptions,
	gpuProductLabel,
	gpusOptions,
	kvOffloadOptions,
	type ModelTemplateObject,
	nodeCapacity,
	parseGpuAmount,
	parseQuantity,
	pickTemplate,
	replicaCountOptions,
	routingOptions,
	templateFootprint,
	templateResources,
	templatesForNodes,
	withReplicas,
	workloadContextLengths,
	workloadDescription,
	workloadLabel,
	workloadOptions
} from './catalog';

function generated(options: {
	workload: 'retrieval' | 'document' | 'agent';
	gpus?: string;
	replicas?: number;
	offload: boolean;
	routing?: boolean;
}): ModelTemplateObject {
	const { workload, gpus = '1', replicas = 1, offload, routing = false } = options;
	const name = `qwen3-8-27b-${workload}-pro6000-${gpus}gpu-${replicas}x-${offload ? 'offload' : 'no-offload'}${routing ? '-routing' : ''}`;
	const maxModelLen = { retrieval: 8192, document: 32768, agent: 65536 }[workload];
	return {
		metadata: {
			name,
			namespace: 'otterscale-system',
			labels: {
				'template.phison.com/template-role': 'deployment',
				'template.phison.com/model': 'qwen3-8-27b',
				'template.phison.com/workload': workload,
				'template.phison.com/gpu-type': 'NVIDIA-RTX-PRO-6000-Blackwell-Server-Edition',
				'template.phison.com/gpus-per-replica': gpus,
				'template.phison.com/replicas': String(replicas),
				'template.phison.com/kv-cache-offload': String(offload),
				'template.phison.com/precise-prefix-cache-routing': String(routing),
				'template.phison.com/vendor': 'Qwen'
			},
			annotations: {
				'template.phison.com/gpu-type': 'NVIDIA RTX PRO 6000 Blackwell Server Edition',
				'template.phison.com/vllm-version': '0.33.0',
				'template.phison.com/max-model-len': String(maxModelLen),
				'template.phison.com/concurrency': '11',
				'template.phison.com/gpu-usage': '2 x 1/2 GPU, 95.6 GiB VRAM',
				'template.phison.com/tensor-parallel-size': '1',
				'template.phison.com/provisional': 'true',
				...(offload
					? {
							'template.phison.com/gpu-kv-cache-gibibytes': '11',
							'template.phison.com/kv-offload-cpu-gibibytes': '22',
							'template.phison.com/kv-offload-storage-default-gibibytes': '44',
							'template.phison.com/kv-offload-storage-minimum-gibibytes': '44'
						}
					: {})
			}
		},
		spec: { replicas }
	};
}

const GPU = 'NVIDIA-RTX-PRO-6000-Blackwell-Server-Edition';

const ALL = (['retrieval', 'document', 'agent'] as const).flatMap((workload) =>
	(['1', '2'] as const).flatMap((gpus) =>
		[false, true].map((offload) => generated({ workload, gpus, offload }))
	)
);

const entry: ModelTemplateObject = {
	metadata: {
		name: 'qwen3-8-27b',
		namespace: 'otterscale-system',
		labels: {
			'template.phison.com/template-role': 'model',
			'template.phison.com/model': 'qwen3-8-27b'
		},
		annotations: {
			'template.phison.com/model-name': 'Qwen3.8 27B',
			'template.phison.com/vendor': 'Alibaba',
			'template.phison.com/description': 'Hybrid-architecture 27B model.'
		}
	},
	spec: { model: { uri: 'pvc://qwen-models/Qwen3.8-27B', name: 'qwen3-8-27b' } }
};

describe('buildTemplateDict', () => {
	it('indexes templates by workload, gpu, count, replicas, offload and routing', () => {
		const dict = buildTemplateDict(ALL);
		expect(workloadOptions(dict)).toEqual(['retrieval', 'document', 'agent']);
		expect(gpuOptions(dict, 'agent')).toEqual([GPU]);
		expect(gpusOptions(dict, 'agent', GPU)).toEqual(['1', '2']);
		expect(replicaCountOptions('2')).toEqual(['1', '2', '3']);
		expect(kvOffloadOptions(dict, 'agent', GPU, '2', '1')).toEqual(['false', 'true']);
		expect(routingOptions(dict, 'agent', GPU, '2', '1', 'false')).toEqual(['false']);
		const template = pickTemplate(dict, {
			workload: 'document',
			gpu: GPU,
			gpus: '2',
			replicas: '1',
			kvOffload: 'true',
			routing: 'false'
		});
		expect(template?.name).toBe('qwen3-8-27b-document-pro6000-2gpu-1x-offload');
		expect(template?.details.maxModelLen).toBe(32768);
		expect(template?.details.concurrency).toBe(11);
		expect(template?.details.vllmVersion).toBe('0.33.0');
		expect(template?.details.kvOffloadCpuGibibytes).toBe(22);
	});

	it('separates routing variants of the same shape', () => {
		const dict = buildTemplateDict([
			generated({ workload: 'retrieval', gpus: 'one-half', replicas: 2, offload: true }),
			generated({
				workload: 'retrieval',
				gpus: 'one-half',
				replicas: 2,
				offload: true,
				routing: true
			})
		]);
		expect(routingOptions(dict, 'retrieval', GPU, 'one-half', '2', 'true')).toEqual([
			'false',
			'true'
		]);
		const routed = pickTemplate(dict, {
			workload: 'retrieval',
			gpu: GPU,
			gpus: 'one-half',
			replicas: '2',
			kvOffload: 'true',
			routing: 'true'
		});
		expect(routed?.name).toContain('-routing');
	});

	it('skips a template missing one of the labels', () => {
		const incomplete = generated({ workload: 'agent', offload: false });
		delete incomplete.metadata!.labels!['template.phison.com/kv-cache-offload'];
		const dict = buildTemplateDict([incomplete]);
		expect(workloadOptions(dict)).toEqual([]);
	});

	it('orders workloads it has no copy for by their shortest context length', () => {
		const withLength = (workload: string, maxModelLen: string | undefined) => {
			const object = generated({ workload: 'agent', offload: false });
			object.metadata!.labels!['template.phison.com/workload'] = workload;
			if (maxModelLen === undefined)
				delete object.metadata!.annotations!['template.phison.com/max-model-len'];
			else object.metadata!.annotations!['template.phison.com/max-model-len'] = maxModelLen;
			return object;
		};
		const dict = buildTemplateDict([
			withLength('uncapped', '1048576'),
			withLength('coding-agent', '262144'),
			withLength('chat', '32768'),
			withLength('agent', '131072'),
			withLength('unmeasured', undefined)
		]);
		expect(workloadOptions(dict)).toEqual([
			'chat',
			'agent',
			'coding-agent',
			'uncapped',
			'unmeasured'
		]);
		expect(workloadContextLengths(dict, 'uncapped')).toEqual([1048576]);
		expect(workloadContextLengths(dict, 'unmeasured')).toEqual([]);
	});

	it('labels a workload it has no copy for from its name', () => {
		expect(workloadLabel('coding-agent')).toBe('Coding agent');
		expect(workloadLabel('long_document')).toBe('Long document');
		expect(workloadDescription('long_document')).toBe('');
	});

	it('defaults a missing routing label to false', () => {
		const object = generated({ workload: 'agent', offload: false });
		delete object.metadata!.labels!['template.phison.com/precise-prefix-cache-routing'];
		const dict = buildTemplateDict([object]);
		expect(routingOptions(dict, 'agent', GPU, '1', '1', 'false')).toEqual(['false']);
	});

	it('sorts GPU shares numerically, word fractions included', () => {
		const templates = ['2', 'one-half', '1', 'one-quarter', '1of3', '10'].map((gpus) => {
			const object = generated({ workload: 'agent', offload: false });
			object.metadata!.name = `fraction-${gpus}`;
			object.metadata!.labels!['template.phison.com/gpus-per-replica'] = gpus;
			return object;
		});
		const dict = buildTemplateDict(templates);
		expect(gpusOptions(dict, 'agent', GPU)).toEqual([
			'one-quarter',
			'1of3',
			'one-half',
			'1',
			'2',
			'10'
		]);
	});

	it('reads the replicas label from spec.replicas when it is missing', () => {
		const object = generated({ workload: 'agent', replicas: 2, offload: false });
		delete object.metadata!.labels!['template.phison.com/replicas'];
		const dict = buildTemplateDict([object]);
		expect(Object.keys(dict.agent[GPU]['1'])).toEqual(['2']);
	});
});

describe('replicas', () => {
	it('offers 1 up to 8 GPUs divided by the GPU per replica, rounded down, at most 3', () => {
		expect(replicaCountOptions('8')).toEqual(['1']);
		expect(replicaCountOptions('4')).toHaveLength(2);
		expect(replicaCountOptions('3')).toHaveLength(2);
		expect(replicaCountOptions('2')).toHaveLength(3);
		expect(replicaCountOptions('1.5')).toHaveLength(3);
		expect(replicaCountOptions('1')).toEqual(['1', '2', '3']);
		expect(replicaCountOptions('3-of-4')).toHaveLength(3);
		expect(replicaCountOptions('4-of-7')).toHaveLength(3);
		expect(replicaCountOptions('2-of-5')).toHaveLength(3);
		expect(replicaCountOptions('one-half')).toHaveLength(3);
		expect(replicaCountOptions('16')).toEqual(['1']);
		expect(replicaCountOptions('unknown')).toEqual(['1']);
		expect(replicaCountOptions('')).toEqual([]);
	});

	it('takes the template measured at one replica for any replica count', () => {
		const dict = buildTemplateDict(ALL);
		const selection = {
			workload: 'agent',
			gpu: GPU,
			gpus: '2',
			replicas: '3',
			kvOffload: 'true',
			routing: 'false'
		};
		expect(kvOffloadOptions(dict, 'agent', GPU, '2', '3')).toEqual(['false', 'true']);
		expect(routingOptions(dict, 'agent', GPU, '2', '3', 'true')).toEqual(['false']);
		expect(pickTemplate(dict, selection)?.name).toBe('qwen3-8-27b-agent-pro6000-2gpu-1x-offload');
	});

	it('prefers a template measured at the chosen replica count', () => {
		const dict = buildTemplateDict([
			generated({ workload: 'agent', gpus: '2', replicas: 1, offload: false }),
			generated({ workload: 'agent', gpus: '2', replicas: 2, offload: false })
		]);
		const pick = (replicas: string) =>
			pickTemplate(dict, {
				workload: 'agent',
				gpu: GPU,
				gpus: '2',
				replicas,
				kvOffload: 'false',
				routing: 'false'
			})?.name;
		expect(pick('2')).toContain('-2x-');
		expect(pick('3')).toContain('-1x-');
	});

	it('sets spec.replicas on a copy and leaves the template alone', () => {
		const template = generated({ workload: 'agent', offload: false });
		const copy = withReplicas(template, '3');
		expect(copy.spec?.replicas).toBe(3);
		expect(template.spec?.replicas).toBe(1);
		expect(copy.metadata).toBe(template.metadata);
		expect(withReplicas(template, '')).toBe(template);
		expect(withReplicas(template, '0')).toBe(template);
	});

	it('keeps a valid replica count and resets one the GPU share no longer allows', () => {
		const dict = buildTemplateDict([
			generated({ workload: 'agent', gpus: '1', offload: false }),
			generated({ workload: 'document', gpus: '4', offload: false })
		]);
		const base = { gpu: GPU, gpus: '', kvOffload: 'false', routing: 'false' };
		expect(coerceSelection(dict, { ...base, workload: 'agent', replicas: '3' }).replicas).toBe('3');
		expect(coerceSelection(dict, { ...base, workload: 'document', replicas: '3' })).toMatchObject({
			gpus: '4',
			replicas: '1'
		});
	});
});

describe('selection', () => {
	const dict = buildTemplateDict(ALL);

	it('defaults to the first workload and smallest count without offload or routing', () => {
		expect(defaultSelection(dict)).toEqual({
			workload: 'retrieval',
			gpu: GPU,
			gpus: '1',
			replicas: '1',
			kvOffload: 'false',
			routing: 'false'
		});
	});

	it('coerces dependent fields when a parent choice changes', () => {
		const partial = buildTemplateDict([
			generated({ workload: 'agent', gpus: '1', offload: false }),
			generated({ workload: 'agent', gpus: '2', offload: true })
		]);
		expect(
			coerceSelection(partial, {
				workload: 'agent',
				gpu: GPU,
				gpus: '2',
				replicas: '1',
				kvOffload: 'false',
				routing: 'false'
			})
		).toEqual({
			workload: 'agent',
			gpu: GPU,
			gpus: '2',
			replicas: '1',
			kvOffload: 'true',
			routing: 'false'
		});
		expect(
			coerceSelection(partial, {
				workload: 'retrieval',
				gpu: 'b300',
				gpus: '8',
				replicas: '9',
				kvOffload: 'true',
				routing: 'true'
			})
		).toEqual({
			workload: 'agent',
			gpu: GPU,
			gpus: '1',
			replicas: '1',
			kvOffload: 'false',
			routing: 'false'
		});
	});

	it('returns empty fields for an empty dict', () => {
		expect(defaultSelection({})).toEqual({
			workload: '',
			gpu: '',
			gpus: '',
			replicas: '',
			kvOffload: '',
			routing: ''
		});
	});
});

describe('describeEntry', () => {
	it('prefers the display name, then the model name, then the object name', () => {
		expect(describeEntry(entry)).toEqual({
			name: 'qwen3-8-27b',
			namespace: 'otterscale-system',
			modelName: 'Qwen3.8 27B',
			vendor: 'Alibaba',
			modelUri: 'pvc://qwen-models/Qwen3.8-27B',
			description: 'Hybrid-architecture 27B model.'
		});
		expect(describeEntry({ metadata: { name: 'bare' }, spec: {} }).modelName).toBe('bare');
	});
});

describe('templateResources', () => {
	it('reads the main container and splits the gpu-usage annotation', () => {
		expect(
			templateResources({
				metadata: {
					annotations: {
						'template.phison.com/gpu-usage': '2 GPUs, 191.2 GiB VRAM'
					}
				},
				spec: {
					template: {
						containers: [
							{ name: 'sidecar', resources: { requests: { cpu: '1' } } },
							{
								name: 'main',
								resources: {
									requests: { cpu: '8', memory: '64Gi' },
									limits: { cpu: '16' }
								}
							}
						]
					}
				}
			})
		).toEqual({ cpu: '8', memory: '64Gi', gpu: '2 GPUs', vram: '191.2 GiB', disk: null });
	});

	it('keeps an unsplittable gpu-usage as the GPU share and handles missing values', () => {
		expect(
			templateResources({
				metadata: { annotations: { 'template.phison.com/gpu-usage': '1 GPU' } },
				spec: {}
			})
		).toEqual({ cpu: null, memory: null, gpu: '1 GPU', vram: null, disk: null });
		expect(templateResources({ spec: {} })).toEqual({
			cpu: null,
			memory: null,
			gpu: null,
			vram: null,
			disk: null
		});
	});

	it('reads the disk from the ephemeral volumes, then from the offload annotation', () => {
		const ephemeral = (storage: string) => ({
			name: 'memx-ssd',
			ephemeral: { volumeClaimTemplate: { spec: { resources: { requests: { storage } } } } }
		});
		expect(
			templateResources({
				spec: { template: { volumes: [{ name: 'sdk' }, ephemeral('2670Gi')] } }
			}).disk
		).toBe('2670Gi');
		expect(
			templateResources({
				spec: { template: { volumes: [ephemeral('512Gi'), ephemeral('512Gi')] } }
			}).disk
		).toBe('1024 GiB');
		expect(
			templateResources({
				metadata: {
					annotations: { 'template.phison.com/kv-offload-storage-default-gibibytes': '44' }
				},
				spec: {}
			}).disk
		).toBe('44Gi');
	});
});

describe('templateFootprint', () => {
	const object: ModelTemplateObject = {
		metadata: {
			annotations: { 'template.phison.com/gpu-usage': '2 GPUs, 537.2 GiB VRAM' }
		},
		spec: {
			template: {
				containers: [{ name: 'main', resources: { requests: { cpu: '86m', memory: '907Gi' } } }],
				volumes: [
					{
						name: 'memx-ssd',
						ephemeral: {
							volumeClaimTemplate: { spec: { resources: { requests: { storage: '2670Gi' } } } }
						}
					}
				]
			}
		}
	};

	it('states one replica as the template does', () => {
		expect(templateFootprint(object, 1)).toEqual({
			vram: { total: '537.2 GiB', perReplica: '537.2 GiB' },
			cpu: { total: '86m', perReplica: '86m' },
			disk: { total: '2670 GiB', perReplica: '2670 GiB' },
			gpu: '2 GPUs'
		});
	});

	it('multiplies by the replica count', () => {
		expect(templateFootprint(object, 3)).toEqual({
			vram: { total: '1611.6 GiB', perReplica: '537.2 GiB' },
			cpu: { total: '258m', perReplica: '86m' },
			disk: { total: '8010 GiB', perReplica: '2670 GiB' },
			gpu: '2 GPUs'
		});
		expect(templateFootprint(object, 0).cpu?.total).toBe('86m');
	});

	it('passes through what it cannot parse and leaves out what is missing', () => {
		expect(
			templateFootprint(
				{ metadata: { annotations: { 'template.phison.com/gpu-usage': '1 GPU, lots VRAM' } } },
				2
			)
		).toEqual({
			vram: { total: 'lots', perReplica: 'lots' },
			cpu: null,
			disk: null,
			gpu: '1 GPU'
		});
	});
});

describe('quantities', () => {
	it('parses Kubernetes quantities and sizes', () => {
		expect(parseQuantity('86m')).toBeCloseTo(0.086);
		expect(parseQuantity('8')).toBe(8);
		expect(parseQuantity('907Gi')).toBe(907 * 2 ** 30);
		expect(parseQuantity('537.2 GiB')).toBeCloseTo(537.2 * 2 ** 30);
		expect(parseQuantity('1G')).toBe(1e9);
		expect(parseQuantity('lots')).toBeNull();
		expect(parseQuantity('12Qi')).toBeNull();
		expect(parseQuantity(undefined)).toBeNull();
	});

	it('formats cores and bytes', () => {
		expect(formatCores(8)).toBe('8 cores');
		expect(formatCores(1)).toBe('1 core');
		expect(formatCores(0.258)).toBe('258m');
		expect(formatCores(0.086 * 3)).toBe('258m');
		expect(formatCores(0.086 * 25)).toBe('2.15 cores');
		expect(formatBytes(512 * 2 ** 20)).toBe('512 MiB');
		expect(formatBytes(1074.4 * 2 ** 30)).toBe('1074.4 GiB');
		expect(formatBytes(12 * 2 ** 40)).toBe('12 TiB');
	});
});

describe('GPU amounts', () => {
	it('parses whole, fractional and word values', () => {
		expect(parseGpuAmount('2')).toEqual({ numerator: 2, denominator: 1 });
		expect(parseGpuAmount('1of3')).toEqual({ numerator: 1, denominator: 3 });
		expect(parseGpuAmount('1/3')).toEqual({ numerator: 1, denominator: 3 });
		expect(parseGpuAmount('3-of-4')).toEqual({ numerator: 3, denominator: 4 });
		expect(parseGpuAmount('one-half')).toEqual({ numerator: 1, denominator: 2 });
		expect(parseGpuAmount('one-quarter')).toEqual({ numerator: 1, denominator: 4 });
		expect(parseGpuAmount('0of3')).toBeNull();
		expect(parseGpuAmount('half')).toBeNull();
		expect(parseGpuAmount(undefined)).toBeNull();
	});

	it('shows the gpu-type annotation for the GPU type, falling back to the label', () => {
		const dict = buildTemplateDict(ALL);
		expect(gpuProductLabel(dict, 'agent', GPU)).toBe(
			'NVIDIA RTX PRO 6000 Blackwell Server Edition'
		);
		const bare = generated({ workload: 'agent', offload: false });
		delete bare.metadata!.annotations!['template.phison.com/gpu-type'];
		expect(gpuProductLabel(buildTemplateDict([bare]), 'agent', GPU)).toBe(GPU);
	});

	it('labels fractions with a slash', () => {
		expect(gpuAmountLabel('one-half')).toBe('1/2');
		expect(gpuAmountLabel('one-quarter')).toBe('1/4');
		expect(gpuAmountLabel('1of3')).toBe('1/3');
		expect(gpuAmountLabel('4-of-7')).toBe('4/7');
		expect(gpuAmountLabel('2')).toBe('2');
		expect(gpuAmountLabel('0.5')).toBe('0.5');
	});
});

describe('capacity', () => {
	const GIB = 2 ** 30;
	const node = (name: string, gpuType: string | undefined, memory: string, disk?: string) =>
		nodeCapacity({
			metadata: {
				name,
				labels: gpuType ? { 'nvidia.com/gpu.product': gpuType } : {},
				annotations: disk
					? { 'capacity.topolvm.io/00default': '1000', 'capacity.topolvm.io/aidaptiv': disk }
					: {}
			},
			status: { allocatable: { memory } }
		});
	const template = (memory: string, storage?: string) => {
		const object = generated({ workload: 'agent', offload: true });
		object.spec = {
			...object.spec,
			template: {
				containers: [{ name: 'main', resources: { requests: { memory } } }],
				volumes: storage
					? [
							{
								name: 'memx-ssd',
								ephemeral: {
									volumeClaimTemplate: { spec: { resources: { requests: { storage } } } }
								}
							}
						]
					: []
			}
		};
		return pickTemplate(buildTemplateDict([object]), {
			workload: 'agent',
			gpu: GPU,
			gpus: '1',
			replicas: '1',
			kvOffload: 'true',
			routing: 'false'
		})!;
	};

	it('reads allocatable memory, the GPU label and the largest TopoLVM free space', () => {
		expect(node('a', GPU, '1056473456Ki', '4086074179584')).toEqual({
			name: 'a',
			gpuType: GPU,
			memory: 1056473456 * 1024,
			disk: 4086074179584
		});
		expect(node('b', undefined, 'unknown')).toEqual({
			name: 'b',
			gpuType: null,
			memory: null,
			disk: null
		});
	});

	it('fits the replicas into the nodes with the GPU type', () => {
		const nodes = [node('a', GPU, '1007Gi', '3805Gi'), node('b', 'other-gpu', '4096Gi', '9Ti')];
		expect(capacityShortfalls(template('285Gi', '816Gi'), 3, nodes)).toEqual([]);
		expect(capacityShortfalls(template('285Gi', '816Gi'), 4, nodes)).toEqual([
			{ resource: 'memory', scope: 'total', required: '1140 GiB', available: '1007 GiB' }
		]);
		expect(capacityShortfalls(template('331Gi', '972Gi'), 4, nodes)).toEqual([
			{ resource: 'memory', scope: 'total', required: '1324 GiB', available: '1007 GiB' },
			{ resource: 'disk', scope: 'total', required: '3888 GiB', available: '3805 GiB' }
		]);
	});

	it('spreads replicas over several nodes but never splits one', () => {
		const nodes = [node('a', GPU, '600Gi'), node('b', GPU, '600Gi')];
		expect(capacityShortfalls(template('586Gi'), 2, nodes)).toEqual([]);
		expect(capacityShortfalls(template('700Gi'), 1, nodes)).toEqual([
			{ resource: 'memory', scope: 'replica', required: '700 GiB', available: '600 GiB' }
		]);
	});

	it('uses every node when none carries the GPU type, and nothing when there are no nodes', () => {
		const unlabelled = [node('a', undefined, '512Gi')];
		expect(capacityShortfalls(template('300Gi'), 2, unlabelled)).toHaveLength(1);
		expect(capacityShortfalls(template('300Gi'), 2, [])).toEqual([]);
		expect(capacityShortfalls(template('300Gi', '100Gi'), 2, unlabelled)).toEqual([
			{ resource: 'memory', scope: 'total', required: '600 GiB', available: '512 GiB' }
		]);
	});

	it('offers only the templates of the cards the nodes carry', () => {
		const B300 = 'NVIDIA-B300-SXM6-AC';
		const pro6000 = generated({ workload: 'agent', offload: false });
		const b300 = generated({ workload: 'document', offload: false });
		b300.metadata = {
			...b300.metadata,
			labels: { ...b300.metadata?.labels, 'template.phison.com/gpu-type': B300 }
		};
		const both = [pro6000, b300];
		expect(templatesForNodes(both, [node('a', GPU, '512Gi')])).toEqual([pro6000]);
		expect(
			templatesForNodes(both, [node('a', B300, '512Gi'), node('b', undefined, '64Gi')])
		).toEqual([b300]);
		expect(templatesForNodes(both, [node('a', 'Tesla-T4', '64Gi')])).toEqual([]);
		// Nothing to tell the templates apart by: no node, or none reporting a card.
		expect(templatesForNodes(both, [])).toEqual(both);
		expect(templatesForNodes(both, [node('a', undefined, '512Gi')])).toEqual(both);
	});

	it('keeps the GiB figure of memory and disk exact', () => {
		expect(formatBytes(1007 * GIB)).toBe('1007 GiB');
	});
});
