<script lang="ts">
	import { ConnectError, createClient, type Transport } from '@connectrpc/connect';
	import { BanIcon } from '@lucide/svelte';
	import FormIcon from '@lucide/svelte/icons/form';
	import { ResourceService } from '@otterscale/api/resource/v1';
	import type { ServingKserveIoV1Alpha2LLMInferenceService } from '@otterscale/types';
	import type { FormValue, Schema, UiSchemaRoot } from '@sjsf/form';
	import { getValueSnapshot, SubmitButton } from '@sjsf/form';
	import Ajv from 'ajv';
	import { JSON_SCHEMA, load } from 'js-yaml';
	import lodash from 'lodash';
	import { mode as themeMode } from 'mode-watcher';
	import { getContext } from 'svelte';
	import Monaco from 'svelte-monaco';
	import { toast } from 'svelte-sonner';
	import { stringify } from 'yaml';

	import Form from '$lib/components/dynamic-form/form.svelte';
	import { fetchAllGpuNodes, type NodeInfo } from '$lib/components/gpu-allocation';
	import {
		ANNOTATION_DEVICES_ALLOCATED,
		getPodNodeName,
		isPodTerminated,
		parsePodGpuAllocations
	} from '$lib/components/gpu-allocation/hami';
	import GPUResource from '$lib/components/kind-viewer/kind-viewer-actions/utils/gpu-resources.svelte';
	import Button from '$lib/components/ui/button/button.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Empty from '$lib/components/ui/empty/index.js';
	import * as Item from '$lib/components/ui/item';
	import { Progress } from '$lib/components/ui/progress/index.js';
	import Spinner from '$lib/components/ui/spinner/spinner.svelte';
	import * as Tabs from '$lib/components/ui/tabs/index.js';

	let {
		cluster,
		namespace,
		group,
		version,
		kind,
		resource,
		schema: jsonSchema,
		object,
		onOpenChangeComplete
	}: {
		cluster: string;
		namespace: string;
		group: string;
		version: string;
		kind: string;
		resource: string;
		schema: Schema;
		object: ServingKserveIoV1Alpha2LLMInferenceService;
		onOpenChangeComplete: () => void;
	} = $props();

	const transport: Transport = getContext('transport');
	const resourceClient = createClient(ResourceService, transport);

	const configResource = 'llminferenceserviceconfigs';

	// A service deployed from a template or a configuration keeps its workload in
	// the configurations named by spec.baseRefs, and its own spec only holds the
	// overrides. The placement form therefore reads the merged spec.
	async function fetchEffectiveSpec(): Promise<Record<string, unknown>> {
		const baseRefs = lodash.get(object, ['spec', 'baseRefs'], []) as Array<{ name?: string }>;
		const bases = await Promise.all(
			baseRefs
				.filter((baseRef) => baseRef?.name)
				.map(async (baseRef) => {
					try {
						const response = await resourceClient.get({
							cluster,
							namespace,
							group,
							version,
							resource: configResource,
							name: baseRef.name
						});
						return lodash.get(response.object, ['spec'], {}) as Record<string, unknown>;
					} catch (error) {
						console.warn(`Failed to read configuration ${baseRef.name}:`, error);
						return {};
					}
				})
		);
		return lodash.merge({}, ...bases, lodash.get(object, ['spec'], {}));
	}

	type Placement = { type?: string; node?: string };
	type Pod = {
		metadata?: {
			labels?: Record<string, string>;
			annotations?: Record<string, string>;
			deletionTimestamp?: string;
		};
	};

	async function fetchPods(): Promise<Pod[]> {
		try {
			const response = await resourceClient.list({
				cluster,
				namespace,
				group: '',
				version: 'v1',
				resource: 'pods',
				labelSelector: `app.kubernetes.io/part-of=llminferenceservice,app.kubernetes.io/name=${object.metadata?.name}`
			});
			return response.items.flatMap((item) => (item.object ? [item.object as Pod] : []));
		} catch (error) {
			console.warn('Failed to list the pods of the service:', error);
			return [];
		}
	}

	// Where the service's GPU pods run now. A value is reported only when every
	// pod of the role agrees, so replicas spread over nodes are not pinned to one.
	function getActualPlacement(pods: Pod[], nodes: NodeInfo[], prefill: boolean): Placement {
		const typeByDevice = new Map(
			nodes.flatMap((node) => node.devices.map((device) => [device.id, device.type] as const))
		);
		const types: string[] = [];
		const nodeNames: string[] = [];
		for (const pod of pods) {
			if (isPodTerminated(pod) || pod.metadata?.deletionTimestamp) continue;
			if ((pod.metadata?.labels?.['llm-d.ai/role'] === 'prefill') !== prefill) continue;

			const allocations = parsePodGpuAllocations(
				pod.metadata?.annotations?.[ANNOTATION_DEVICES_ALLOCATED]
			);
			if (allocations.length === 0) continue;

			for (const allocation of allocations) {
				const type = typeByDevice.get(allocation.uuid);
				if (type && !types.includes(type)) types.push(type);
			}
			const nodeName = getPodNodeName(pod);
			if (nodeName && !nodeNames.includes(nodeName)) nodeNames.push(nodeName);
		}
		return {
			type: types.length === 1 ? types[0] : undefined,
			node: nodeNames.length === 1 ? nodeNames[0] : undefined
		};
	}

	// What the spec asks for wins; what it leaves open shows where the pods run.
	// The node is only carried over when it belongs to the chosen GPU type.
	function getInitialPlacement(specified: Placement, actual: Placement): Placement {
		const type = specified.type ?? actual.type;
		const node = specified.node ?? (type === actual.type ? actual.node : undefined);
		return { type, node };
	}

	function getSpecifiedPlacement(spec: Record<string, unknown>, path: string[]): Placement {
		return {
			type: lodash.get(spec, [...path, 'annotations', 'nvidia.com/use-gputype']),
			node: lodash.get(spec, [...path, 'template', 'nodeSelector', 'kubernetes.io/hostname'])
		};
	}

	let values = $state(getInitialValues());

	function getInitialValues() {
		return lodash.cloneDeep(object) as ServingKserveIoV1Alpha2LLMInferenceService & {
			metadata?: Record<string, unknown>;
		};
	}

	let value = $derived.by(() => {
		const filtered = lodash.cloneDeep(values);
		return stringify(filtered);
	});

	type GPUDevice = { type: string; node: string };

	function getAllGPUDevices(nodes: NodeInfo[]): GPUDevice[] {
		return nodes.flatMap((node) =>
			node.devices.map((device) => ({
				type: device.type,
				node: node.name
			}))
		);
	}

	function getResourceTopology(devices: GPUDevice[]): Record<string, string[]> {
		const container: Record<string, Set<string>> = {};
		for (const { type, node } of devices) {
			if (!container[type]) {
				container[type] = new Set();
			}
			container[type].add(node);
		}

		const resourceTopology: Record<string, string[]> = {};
		for (const [type, nodes] of Object.entries(container)) {
			resourceTopology[type] = [...nodes];
		}
		return resourceTopology;
	}

	function getWorkloadPlacementSchema(resourceTopology: Record<string, string[]>): Schema {
		const types = Object.keys(resourceTopology);
		if (types.length === 0) {
			return {
				type: 'object',
				properties: {
					type: { type: 'string', title: 'Type' }
				}
			};
		}
		return {
			type: 'object',
			properties: {
				type: { type: 'string', title: 'Type', enum: types }
			},
			dependencies: {
				type: {
					oneOf: Object.entries(resourceTopology).map(([type, nodes]) => ({
						properties: {
							type: { enum: [type] },
							node: { type: 'string', title: 'Node', enum: nodes }
						}
					}))
				}
			}
		};
	}

	const steps = Array.from({ length: 2 }, (_, index) => String(index + 1));
	const [firstStep] = steps;
	let currentStep = $state(firstStep);
	const currentIndex = $derived(steps.indexOf(currentStep));
	function handleNext() {
		currentStep = steps[Math.min(currentIndex + 1, steps.length - 1)];
	}
	function handlePrevious() {
		currentStep = steps[Math.max(currentIndex - 1, 0)];
	}
	function reset() {
		currentStep = firstStep;
	}

	let open = $state(false);
	let isSubmitting = $state(false);
</script>

{#snippet gpuResources()}
	<GPUResource />
{/snippet}

<Dialog.Root
	bind:open
	onOpenChangeComplete={(isOpen) => {
		onOpenChangeComplete?.();
		if (!isOpen) {
			reset();
		}
	}}
>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Item.Root {...props} class="w-full p-0 text-xs" size="sm">
				<Item.Media>
					<FormIcon />
				</Item.Media>
				<Item.Content>
					<Item.Title>Update</Item.Title>
				</Item.Content>
			</Item.Root>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[95vh] min-w-[38vw] overflow-auto"
		onInteractOutside={(e) => e.preventDefault()}
	>
		<Item.Root class="p-0">
			<Progress value={currentIndex + 1} max={steps.length} class="mt-1 mr-6" />
			<Item.Content class="text-left">
				<Item.Title class="text-xl font-bold">{kind}</Item.Title>
				<Item.Description>{lodash.get(jsonSchema, 'description')}</Item.Description>
			</Item.Content>
		</Item.Root>
		<Tabs.Root value={currentStep}>
			<!-- Step 1: Workload Placement -->
			<Tabs.Content value={steps[0]}>
				{#await Promise.all( [fetchAllGpuNodes(resourceClient, cluster), fetchEffectiveSpec(), fetchPods()] )}
					<Empty.Root>
						<Empty.Header>
							<Empty.Media variant="icon">
								<Spinner />
							</Empty.Media>
							<Empty.Title>Loading</Empty.Title>
						</Empty.Header>
					</Empty.Root>
				{:then [allGPUNodes, effectiveSpec, pods]}
					{@const allGPUDevices = getAllGPUDevices(allGPUNodes)}
					{@const resourceTopology = getResourceTopology(allGPUDevices)}
					{@const gpuWorkloadPlacementSchema = getWorkloadPlacementSchema(resourceTopology)}
					{@const isPrefillDecode = lodash.has(effectiveSpec, 'prefill')}
					{@const isSingleNode = !isPrefillDecode}
					{#if isSingleNode}
						<Form
							schema={{
								title: 'Workload Placement',
								description:
									'Control where this workload runs by selecting target nodes and GPU types.',
								...gpuWorkloadPlacementSchema
							} as Schema}
							uiSchema={{
								'ui:options': {
									translations: {
										submit: 'Next'
									},
									action: gpuResources
								},
								type: {
									'ui:components': {
										stringField: 'enumField',
										selectWidget: 'comboboxWidget'
									}
								},
								node: {
									'ui:components': {
										stringField: 'enumField',
										selectWidget: 'comboboxWidget'
									}
								}
							} as UiSchemaRoot}
							initialValue={getInitialPlacement(
								getSpecifiedPlacement(effectiveSpec, []),
								getActualPlacement(pods, allGPUNodes, false)
							) as FormValue}
							handleSubmit={{
								posthook: (form) => {
									const value = getValueSnapshot(form);

									const type = lodash.get(value, 'type') as string | undefined;
									if (type) {
										lodash.set(values, ['spec', 'annotations', 'nvidia.com/use-gputype'], type);
									}

									const node = lodash.get(value, 'node') as string | undefined;
									if (node) {
										lodash.set(
											values,
											['spec', 'template', 'nodeSelector', 'kubernetes.io/hostname'],
											node
										);
									}

									handleNext();
								}
							}}
						>
							{#snippet actions()}
								<div class="flex w-full items-center justify-between gap-3">
									<Button
										onclick={() => {
											handlePrevious();
										}}
										disabled={currentIndex === 0}
									>
										Previous
									</Button>
									<SubmitButton />
								</div>
							{/snippet}
						</Form>
					{:else if isPrefillDecode}
						<Form
							schema={{
								title: 'Workload Placement',
								type: 'object',
								properties: {
									decode: { title: 'Decode', ...gpuWorkloadPlacementSchema },
									prefill: { title: 'Prefill', ...gpuWorkloadPlacementSchema }
								}
							} as Schema}
							uiSchema={{
								'ui:options': {
									translations: {
										submit: 'Next'
									},
									action: gpuResources
								},
								Decode: {
									type: {
										'ui:components': {
											stringField: 'enumField',
											selectWidget: 'comboboxWidget'
										}
									},
									node: {
										'ui:components': {
											stringField: 'enumField',
											selectWidget: 'comboboxWidget'
										}
									}
								},
								Prefill: {
									type: {
										'ui:components': {
											stringField: 'enumField',
											selectWidget: 'comboboxWidget'
										}
									},
									node: {
										'ui:components': {
											stringField: 'enumField',
											selectWidget: 'comboboxWidget'
										}
									}
								}
							} as UiSchemaRoot}
							initialValue={{
								decode: getInitialPlacement(
									getSpecifiedPlacement(effectiveSpec, []),
									getActualPlacement(pods, allGPUNodes, false)
								),
								prefill: getInitialPlacement(
									getSpecifiedPlacement(effectiveSpec, ['prefill']),
									getActualPlacement(pods, allGPUNodes, true)
								)
							} as FormValue}
							handleSubmit={{
								posthook: (form) => {
									const value = getValueSnapshot(form);

									const decodeType = lodash.get(value, 'decode.type') as string | undefined;
									if (decodeType) {
										lodash.set(
											values,
											['spec', 'annotations', 'nvidia.com/use-gputype'],
											decodeType
										);
									}

									const decodeNode = lodash.get(value, 'decode.node') as string | undefined;
									if (decodeNode) {
										lodash.set(
											values,
											['spec', 'template', 'nodeSelector', 'kubernetes.io/hostname'],
											decodeNode
										);
									}

									const prefillType = lodash.get(value, 'prefill.type') as string | undefined;
									if (prefillType) {
										lodash.set(
											values,
											['spec', 'prefill', 'annotations', 'nvidia.com/use-gputype'],
											prefillType
										);
									}

									const prefillNode = lodash.get(value, 'prefill.node') as string | undefined;
									if (prefillNode) {
										lodash.set(
											values,
											['spec', 'prefill', 'template', 'nodeSelector', 'kubernetes.io/hostname'],
											prefillNode
										);
									}

									handleNext();
								}
							}}
						>
							{#snippet actions()}
								<div class="flex w-full items-center justify-between gap-3">
									<Button onclick={() => handlePrevious()} disabled={currentIndex === 0}>
										Previous
									</Button>
									<SubmitButton />
								</div>
							{/snippet}
						</Form>
					{/if}
				{:catch error}
					<Empty.Root>
						<Empty.Header class="**:text-destructive">
							<Empty.Media variant="icon" class="bg-destructive/30">
								<BanIcon />
							</Empty.Media>
							<Empty.Title>Failed to Load Resources.</Empty.Title>
						</Empty.Header>
						<Empty.Content>{(error as Error).message}</Empty.Content>
					</Empty.Root>
				{/await}
			</Tabs.Content>

			<!-- Step 2: YAML Review + Submit -->
			<Tabs.Content value={steps[1]} class="min-h-[77vh]">
				<div class="flex h-full flex-col gap-3">
					<Monaco
						options={{
							language: 'yaml',
							padding: { top: 24 },
							automaticLayout: true,
							folding: true,
							foldingStrategy: 'indentation',
							showFoldingControls: 'always'
						}}
						bind:value
						theme={themeMode.current === 'dark' ? 'vs-dark' : 'vs-light'}
					/>
					<Button
						class="mt-auto w-full"
						onclick={() => {
							if (isSubmitting) return;

							isSubmitting = true;

							const jsonSchemaValidator = new Ajv({
								allErrors: true,
								strict: false
							});
							const validate = jsonSchemaValidator.compile(jsonSchema);

							const isValid = validate(load(value, { schema: JSON_SCHEMA }));

							if (!isValid) {
								console.error(`Validation errors: ${JSON.stringify(validate.errors)}`);
								toast.error('Validation failed. Please check the YAML.');
								isSubmitting = false;
								return;
							}

							const name = lodash.get(load(value, { schema: JSON_SCHEMA }), 'metadata.name');

							toast.promise(
								async () => {
									const manifest = new TextEncoder().encode(value);

									await resourceClient.update({
										cluster,
										namespace,
										name,
										group,
										version,
										resource,
										manifest,
										fieldManager: 'otterscale-web-ui'
									});
								},
								{
									loading: `Updating ${kind} ${name}...`,
									success: () => {
										return `Successfully updated ${kind} ${name}`;
									},
									error: (error) => {
										console.error(`Failed to update ${kind} ${name}:`, error);
										return `Failed to update ${kind} ${name}: ${(error as ConnectError).message}`;
									},
									finally() {
										isSubmitting = false;
										open = false;
									}
								}
							);
						}}
					>
						Update
					</Button>
				</div>
			</Tabs.Content>
		</Tabs.Root>
	</Dialog.Content>
</Dialog.Root>
