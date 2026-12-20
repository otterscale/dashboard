<script lang="ts">
	import { createClient, type Transport } from '@connectrpc/connect';
	import BotIcon from '@lucide/svelte/icons/bot';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { type ListRequest, ResourceService } from '@otterscale/api/resource/v1';
	import type { ServingKserveIoV1Alpha2LLMInferenceServiceConfig } from '@otterscale/types';
	import type { Schema } from '@sjsf/form';
	import type { ValidateFunction } from 'ajv';
	import { getContext, untrack } from 'svelte';

	import View from '$lib/components/kind-viewer/kind-viewer-actions/default/view.svelte';
	import Copy from '$lib/components/kind-viewer/kind-viewer-actions/modeltemplate/copy.svelte';
	import Deploy from '$lib/components/kind-viewer/kind-viewer-actions/modeltemplate/deploy.svelte';
	import {
		buildTemplateDict,
		capacityShortfalls,
		coerceSelection,
		defaultSelection,
		describeEntry,
		gpuOptions,
		gpuProductLabel,
		kvOffloadOptions,
		type ModelTemplate,
		type ModelTemplateObject,
		type NodeCapacity,
		nodeCapacity,
		type NodeObject,
		pickTemplate,
		replicaCountOptions,
		routingOptions,
		type Selection,
		templateFootprint,
		templatesForNodes,
		withReplicas,
		workloadDescription,
		workloadLabel,
		workloadOptions
	} from '$lib/components/kind-viewer/kind-viewer-grid-layouts/modeltemplate/catalog';
	import {
		deploymentSelector,
		TEMPLATE_ANNOTATIONS,
		TEMPLATE_LABELS
	} from '$lib/components/kind-viewer/kind-viewer-grid-layouts/modeltemplate/contract';
	import {
		describeFeatures,
		type FeatureDescription
	} from '$lib/components/kind-viewer/kind-viewer-grid-layouts/modeltemplate/features';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import Button from '$lib/components/ui/button/button.svelte';
	import * as Card from '$lib/components/ui/card/index.js';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Empty from '$lib/components/ui/empty/index.js';
	import * as Field from '$lib/components/ui/field/index.js';
	import * as Item from '$lib/components/ui/item';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Separator } from '$lib/components/ui/separator/index.js';
	import { Spinner } from '$lib/components/ui/spinner/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip';

	export type ConfigureAction = 'view' | 'copy' | 'deploy';

	let {
		action,
		cluster,
		namespace,
		group,
		version,
		kind,
		resource,
		schema,
		validate,
		entry,
		open = $bindable(false)
	}: {
		action: ConfigureAction;
		cluster: string;
		namespace: string;
		group: string;
		version: string;
		kind: string;
		resource: string;
		schema: Schema;
		validate: ValidateFunction;
		entry: ServingKserveIoV1Alpha2LLMInferenceServiceConfig;
		open?: boolean;
	} = $props();

	const transport: Transport = getContext('transport');
	const resourceClient = createClient(ResourceService, transport);

	const RESOURCE_NAMES = { memory: 'memory', disk: 'KV cache disk' } as const;

	const ACTION_LABELS: Record<ConfigureAction, string> = {
		view: 'View',
		copy: 'Copy',
		deploy: 'Deploy'
	};

	let templates: ModelTemplateObject[] = $state([]);
	let templatesLoading = $state(false);
	let templatesError: string | undefined = $state(undefined);
	let loadToken = 0;
	/**
	 * The cluster's nodes: a deploy offers only the cards they carry, and warns when the
	 * replicas outgrow them. Empty when they cannot be read.
	 */
	let nodes: NodeCapacity[] = $state([]);

	const summary = $derived(describeEntry(entry));
	// Viewing or copying a template needs no node; deploying one does.
	const offered = $derived(action === 'deploy' ? templatesForNodes(templates, nodes) : templates);
	const dict = $derived(buildTemplateDict(offered));
	const otherCards = $derived(
		offered.length === 0
			? [
					...new Set(
						templates.map(
							(template) =>
								template.metadata?.annotations?.[TEMPLATE_ANNOTATIONS.gpuType] ??
								template.metadata?.labels?.[TEMPLATE_LABELS.gpuType]
						)
					)
				]
					.filter((card) => card !== undefined)
					.sort()
			: []
	);

	let selection: Selection = $state({
		workload: '',
		gpu: '',
		gpus: '',
		replicas: '',
		kvOffload: 'false',
		routing: 'false'
	});
	let pendingTemplate: ModelTemplate | undefined = $state(undefined);
	let pendingObject: ServingKserveIoV1Alpha2LLMInferenceServiceConfig | undefined =
		$state(undefined);
	let pendingAction: ConfigureAction | undefined = $state(undefined);
	let handoffOpen = $state(false);
	/** Set when the deploy wizard hands back, so reopening keeps the choices. */
	let returning = false;

	async function listTemplates(): Promise<ModelTemplateObject[]> {
		const modelLabel = entry.metadata?.labels?.[TEMPLATE_LABELS.model];
		if (!modelLabel) return [];
		const items: ModelTemplateObject[] = [];
		let continueToken: string | undefined = undefined;
		do {
			const response = await resourceClient.list({
				cluster,
				namespace: entry.metadata?.namespace,
				group,
				version,
				resource,
				labelSelector: deploymentSelector(modelLabel),
				continue: continueToken
			} as ListRequest);
			continueToken = response.continue;
			for (const item of response.items) {
				if (item.object) items.push(item.object as unknown as ModelTemplateObject);
			}
		} while (continueToken);
		return items;
	}

	async function loadNodes() {
		try {
			const response = await resourceClient.list({
				cluster,
				group: '',
				version: 'v1',
				resource: 'nodes',
				namespace: ''
			} as ListRequest);
			nodes = response.items
				.filter((item) => item.object)
				.map((item) => nodeCapacity(item.object as unknown as NodeObject));
		} catch (error) {
			// Without the nodes there is nothing to compare against; the dialog works on.
			console.warn('Failed to list the nodes:', error);
			nodes = [];
		}
	}

	async function loadTemplates() {
		const token = ++loadToken;
		templatesLoading = true;
		templatesError = undefined;
		try {
			// The nodes decide which templates are offered, so the first choice waits for both.
			const [items] = await Promise.all([listTemplates(), loadNodes()]);
			if (token !== loadToken) return;
			templates = items;
			selection = defaultSelection(dict);
		} catch (error) {
			if (token !== loadToken) return;
			console.error('Failed to list deployment templates:', error);
			templatesError = error instanceof Error ? error.message : String(error);
		} finally {
			if (token === loadToken) templatesLoading = false;
		}
	}

	$effect(() => {
		if (!open) return;
		untrack(() => {
			if (returning) {
				returning = false;
				return;
			}
			templates = [];
			selection = {
				workload: '',
				gpu: '',
				gpus: '',
				replicas: '',
				kvOffload: 'false',
				routing: 'false'
			};
			loadTemplates();
		});
	});

	const workloads = $derived(workloadOptions(dict));
	const gpus = $derived(gpuOptions(dict, selection.workload));
	const replicaCounts = $derived(replicaCountOptions(selection.gpus));
	const kvValues = $derived(
		kvOffloadOptions(dict, selection.workload, selection.gpu, selection.gpus, selection.replicas)
	);
	const kvOn = $derived(kvValues.includes('true'));
	const kvOff = $derived(kvValues.includes('false'));
	const routingValues = $derived(
		routingOptions(
			dict,
			selection.workload,
			selection.gpu,
			selection.gpus,
			selection.replicas,
			selection.kvOffload
		)
	);
	const routingOn = $derived(routingValues.includes('true'));
	const routingOff = $derived(routingValues.includes('false'));
	const chosen = $derived(pickTemplate(dict, selection));
	const replicaCount = $derived(Number(selection.replicas) || 1);
	const shortfalls = $derived(chosen ? capacityShortfalls(chosen, replicaCount, nodes) : []);

	function update(patch: Partial<Selection>) {
		selection = coerceSelection(dict, { ...selection, ...patch });
	}

	function proceed() {
		if (!chosen) return;
		pendingTemplate = chosen;
		pendingObject = withReplicas(
			chosen.object as ServingKserveIoV1Alpha2LLMInferenceServiceConfig,
			selection.replicas
		);
		pendingAction = action;
		open = false;
	}

	function formatTokens(tokens: number): string {
		const mebi = 1024 * 1024;
		if (tokens >= mebi && tokens % mebi === 0) return `${tokens / mebi}M`;
		return tokens >= 1024 && tokens % 1024 === 0 ? `${tokens / 1024}K` : String(tokens);
	}

	/** A per-replica figure, prefixed with the replica count when there is more than one. */
	function timesReplicas(perReplica: string): string {
		return replicaCount > 1 ? `${replicaCount} × ${perReplica}` : perReplica;
	}

	function replicaLabel(count: string): string {
		return `${count} ${count === '1' ? 'replica' : 'replicas'}`;
	}
</script>

{#snippet stat(label: string, value: string | undefined, caption: string)}
	<Item.Root size="xs" class="items-start p-0">
		<Item.Content>
			<Item.Description>{label}</Item.Description>
			<Item.Title class="text-lg font-semibold tabular-nums">{value ?? '–'}</Item.Title>
			<Item.Description>{caption}</Item.Description>
		</Item.Content>
	</Item.Root>
{/snippet}

<!-- The sixth cell of the stat grid. It reads like the five beside it - a label over
     a value - but the value is a name, not a figure, so a dotted underline marks it as
     the one cell that carries a tooltip: what the combination actually does. -->
{#snippet profile(features: FeatureDescription)}
	<Tooltip.Root>
		<Tooltip.Trigger class="cursor-help self-start text-left">
			<Item.Root size="xs" class="items-start p-0">
				<Item.Content>
					<Item.Description>Features</Item.Description>
					<Item.Title
						class="line-clamp-2 text-lg font-semibold underline decoration-muted-foreground decoration-dotted underline-offset-4"
					>
						{features.label}
					</Item.Title>
				</Item.Content>
			</Item.Root>
		</Tooltip.Trigger>
		<Tooltip.Content class="flex flex-col items-start gap-1.5 text-left">
			<p>{features.description}</p>
			<p>{features.suitedFor}</p>
		</Tooltip.Content>
	</Tooltip.Root>
{/snippet}

<Dialog.Root
	bind:open
	onOpenChangeComplete={(isOpen) => {
		if (!isOpen && pendingTemplate) handoffOpen = true;
	}}
>
	<Dialog.Content
		class="max-h-[95vh] overflow-auto sm:max-w-2xl"
		onInteractOutside={(e) => e.preventDefault()}
	>
		<Dialog.Header>
			<Item.Root class="p-0">
				<Item.Media variant="image" class="bg-muted">
					<BotIcon />
				</Item.Media>
				<Item.Content class="min-w-0 text-left">
					<Dialog.Title class="truncate">{ACTION_LABELS[action]} — {summary.modelName}</Dialog.Title
					>
					<Dialog.Description class="truncate">
						{summary.modelUri ?? `${templates.length} templates`}
					</Dialog.Description>
				</Item.Content>
			</Item.Root>
		</Dialog.Header>

		{#if templatesLoading}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><Spinner /></Empty.Media>
					<Empty.Title>Listing the deployment templates of this model</Empty.Title>
				</Empty.Header>
			</Empty.Root>
		{:else if templatesError}
			<Alert.Root variant="destructive">
				<TriangleAlertIcon />
				<Alert.Title>Could not list the deployment templates</Alert.Title>
				<Alert.Description>{templatesError}</Alert.Description>
			</Alert.Root>
		{:else if otherCards.length > 0}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><TriangleAlertIcon /></Empty.Media>
					<Empty.Title>No template for the GPUs of this cluster</Empty.Title>
					<Empty.Description>
						The templates of this model are for {otherCards.join(', ')}, which no node carries.
					</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else if workloads.length === 0}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><TriangleAlertIcon /></Empty.Media>
					<Empty.Title>No deployment templates</Empty.Title>
					<Empty.Description>
						No deployment template of this model carries the workload, GPU, replicas and KV cache
						offload labels.
					</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			<Field.Group class="gap-6">
				<Field.Field>
					<Field.Label for="workload">Workload</Field.Label>
					<Select.Root
						type="single"
						value={selection.workload}
						onValueChange={(value) => update({ workload: value })}
					>
						<Select.Trigger id="workload" class="w-full">
							<span class="truncate">{workloadLabel(selection.workload)}</span>
						</Select.Trigger>
						<Select.Content>
							{#each workloads as workload (workload)}
								<Select.Item value={workload} label={workloadLabel(workload)} />
							{/each}
						</Select.Content>
					</Select.Root>
					{#if workloadDescription(selection.workload)}
						<Field.Description>{workloadDescription(selection.workload)}</Field.Description>
					{/if}
				</Field.Field>

				<!-- A card's name is long and a replica count is short, so the card takes two thirds. -->
				<div class="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
					<Field.Field>
						<Field.Label for="gpu-type">Type</Field.Label>
						<Select.Root
							type="single"
							value={selection.gpu}
							onValueChange={(value) => update({ gpu: value })}
						>
							<Select.Trigger id="gpu-type" class="w-full">
								<span class="truncate"
									>{gpuProductLabel(dict, selection.workload, selection.gpu)}</span
								>
							</Select.Trigger>
							<Select.Content>
								{#each gpus as gpu (gpu)}
									<Select.Item value={gpu} label={gpuProductLabel(dict, selection.workload, gpu)} />
								{/each}
							</Select.Content>
						</Select.Root>
					</Field.Field>

					<Field.Field>
						<Field.Label for="replica-count">Replicas</Field.Label>
						<Select.Root
							type="single"
							value={selection.replicas}
							onValueChange={(value) => update({ replicas: value })}
						>
							<Select.Trigger id="replica-count" class="w-full">
								<span class="truncate"
									>{selection.replicas ? replicaLabel(selection.replicas) : '–'}</span
								>
							</Select.Trigger>
							<Select.Content>
								{#each replicaCounts as count (count)}
									<Select.Item value={count} label={replicaLabel(count)} />
								{/each}
							</Select.Content>
						</Select.Root>
					</Field.Field>
				</div>

				<Field.Field orientation="horizontal">
					<Field.Content>
						<Field.Label for="kv-offload">KV cache offload</Field.Label>
						<Field.Description>
							{#if kvOn && kvOff}
								Keep evicted KV cache in host memory and on disk, so repeated prefixes skip prefill.
							{:else if kvOn}
								Every template for this choice offloads the KV cache.
							{:else}
								No template for this choice offloads the KV cache.
							{/if}
						</Field.Description>
					</Field.Content>
					<Switch
						id="kv-offload"
						checked={selection.kvOffload === 'true'}
						onCheckedChange={(checked) => update({ kvOffload: String(checked) })}
						disabled={!(kvOn && kvOff)}
					/>
				</Field.Field>

				<Field.Field orientation="horizontal">
					<Field.Content>
						<Field.Label for="prefix-routing">Precise prefix cache routing</Field.Label>
						<Field.Description>
							{#if routingOn && routingOff}
								Send each request to the replica holding the longest prefix of its prompt in KV
								cache.
							{:else if routingOn}
								Every template for this choice routes by the precise prefix cache.
							{:else}
								No template for this choice routes by the precise prefix cache.
							{/if}
						</Field.Description>
					</Field.Content>
					<Switch
						id="prefix-routing"
						checked={selection.routing === 'true'}
						onCheckedChange={(checked) => update({ routing: String(checked) })}
						disabled={!(routingOn && routingOff)}
					/>
				</Field.Field>
			</Field.Group>

			{#if chosen}
				{@const details = chosen.details}
				{@const footprint = templateFootprint(chosen.object, replicaCount)}
				{@const features = describeFeatures(chosen.kvOffload === 'true', chosen.routing === 'true')}
				<Card.Root size="sm">
					<Card.Content class="flex flex-col gap-4">
						<Item.Group class="grid grid-cols-3">
							{@render stat(
								'VRAM',
								footprint.vram?.total,
								footprint.gpu ? timesReplicas(footprint.gpu) : 'in total'
							)}
							{@render stat(
								'CPU',
								footprint.cpu?.total,
								footprint.cpu && replicaCount > 1
									? timesReplicas(footprint.cpu.perReplica)
									: 'requested'
							)}
							{@render stat(
								'Disk',
								footprint.disk?.total,
								!footprint.disk
									? 'no KV cache disk'
									: replicaCount > 1
										? `${timesReplicas(footprint.disk.perReplica)} KV cache`
										: 'KV cache'
							)}
						</Item.Group>
						<Separator />
						<Item.Group class="grid grid-cols-3">
							{@render stat(
								'Concurrency',
								details.concurrency?.toString(),
								`requests${replicaCount > 1 ? ` × ${replicaCount} replicas` : ''}`
							)}
							{@render stat(
								'Context length',
								details.maxModelLen !== null ? formatTokens(details.maxModelLen) : undefined,
								'tokens'
							)}
							{@render profile(features)}
						</Item.Group>
					</Card.Content>
					{#if selection.kvOffload === 'true' && details.kvOffloadCpuGibibytes !== null}
						<Card.Footer>
							<Card.Description>
								KV cache offload tiers: {details.kvOffloadCpuGibibytes} Gi host memory{details.kvOffloadStorageDefaultGibibytes !==
								null
									? ` + ${details.kvOffloadStorageDefaultGibibytes} Gi disk`
									: ''} per replica.
							</Card.Description>
						</Card.Footer>
					{/if}
				</Card.Root>
				{#if shortfalls.length > 0}
					<Alert.Root>
						<TriangleAlertIcon />
						<Alert.Title>May not fit the cluster</Alert.Title>
						<Alert.Description>
							<ul class="list-disc pl-4">
								{#each shortfalls as shortfall (shortfall.resource)}
									<li>
										{shortfall.scope === 'replica'
											? `One replica needs ${shortfall.required} of ${RESOURCE_NAMES[shortfall.resource]}; the largest node has ${shortfall.available}.`
											: `${replicaCount} replicas need ${shortfall.required} of ${RESOURCE_NAMES[shortfall.resource]}; the nodes have ${shortfall.available} in all.`}
									</li>
								{/each}
							</ul>
							Replicas that do not fit stay pending. Other workloads on the nodes take from the same capacity.
						</Alert.Description>
					</Alert.Root>
				{/if}
				{#if details.provisional}
					<Alert.Root>
						<TriangleAlertIcon />
						<Alert.Title>Provisional</Alert.Title>
						<Alert.Description>
							Capacity and resources are predictions, not measurements.
						</Alert.Description>
					</Alert.Root>
				{/if}
			{:else}
				<Alert.Root>
					<TriangleAlertIcon />
					<Alert.Title>No matching template</Alert.Title>
					<Alert.Description>
						No template of this model matches the selected workload, GPU, KV cache offload and
						routing.
					</Alert.Description>
				</Alert.Root>
			{/if}
		{/if}

		<Dialog.Footer>
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button disabled={!chosen} onclick={proceed}>{ACTION_LABELS[action]}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

{#if pendingTemplate && pendingObject && pendingAction === 'view'}
	<View
		bind:open={handoffOpen}
		hideTrigger
		{schema}
		object={pendingObject}
		onOpenChangeComplete={(isOpen) => {
			if (!isOpen) pendingTemplate = undefined;
		}}
	/>
{:else if pendingTemplate && pendingObject && pendingAction === 'copy'}
	<Copy
		bind:open={handoffOpen}
		hideTrigger
		{cluster}
		{namespace}
		{group}
		{version}
		{kind}
		{resource}
		{schema}
		{validate}
		object={pendingObject}
		onOpenChangeComplete={(isOpen) => {
			if (!isOpen) pendingTemplate = undefined;
		}}
	/>
{:else if pendingTemplate && pendingObject && pendingAction === 'deploy'}
	<Deploy
		bind:open={handoffOpen}
		hideTrigger
		{cluster}
		{namespace}
		{schema}
		onBack={() => {
			returning = true;
			handoffOpen = false;
		}}
		object={pendingObject}
		onOpenChangeComplete={(isOpen) => {
			if (isOpen) return;
			pendingTemplate = undefined;
			if (returning) open = true;
		}}
	/>
{/if}
