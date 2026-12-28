<script lang="ts">
	import { ConnectError, createClient, type Transport } from '@connectrpc/connect';
	import Plus from '@lucide/svelte/icons/plus';
	import { ResourceService } from '@otterscale/api/resource/v1';
	import type { RbacAuthorizationK8SIoV1ClusterRole } from '@otterscale/types';
	import type { FormValue, Schema, UiSchemaRoot } from '@sjsf/form';
	import { SubmitButton } from '@sjsf/form';
	import Ajv from 'ajv';
	import { load } from 'js-yaml';
	import lodash from 'lodash';
	import { mode as themeMode } from 'mode-watcher';
	import { getContext } from 'svelte';
	import Monaco from 'svelte-monaco';
	import { toast } from 'svelte-sonner';
	import { stringify } from 'yaml';

	import Form from '$lib/components/dynamic-form/form.svelte';
	import { clusterGroupOptions } from '$lib/components/dynamic-form/grant-options';
	import ComboboxWidget from '$lib/components/dynamic-form/widgets/combobox.svelte';
	import Button from '$lib/components/ui/button/button.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Item from '$lib/components/ui/item';
	import { Progress } from '$lib/components/ui/progress/index.js';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import { m } from '$lib/messages';

	let {
		schema: jsonSchema,
		cluster,
		group,
		version,
		kind,
		resource,
		open = $bindable(false),
		showTrigger = true,
		onsuccess
	}: {
		schema: Schema;
		cluster: string;
		group: string;
		version: string;
		kind: string;
		resource: string;
		open?: boolean;
		showTrigger?: boolean;
		onsuccess?: () => void;
	} = $props();

	const transport: Transport = getContext('transport');
	const resourceClient = createClient(ResourceService, transport);

	// Container for Data.
	let values = $state(getInitialValues());

	function getInitialValues() {
		return {
			apiVersion: group ? `${group}/${version}` : version,
			kind,
			metadata: { name: '' as string },
			roleRef: { name: '' as string },
			subjectKind: 'User' as string,
			subjects: '' as string,
			serviceAccount: {
				name: '' as string,
				namespace: '' as string
			}
		};
	}

	// Derived submission values (proper ClusterRoleBinding structure)
	const submissionValues = $derived.by(() => {
		const sk = values.subjectKind as string;
		let subjectEntry;
		switch (sk) {
			case 'Group':
				subjectEntry = {
					kind: 'Group',
					name: values.subjects,
					apiGroup: group || 'rbac.authorization.k8s.io'
				};
				break;
			case 'ServiceAccount':
				subjectEntry = {
					kind: 'ServiceAccount',
					name: values.serviceAccount?.name ?? '',
					namespace: values.serviceAccount?.namespace ?? ''
				};
				break;
			case 'User':
			default:
				subjectEntry = {
					kind: 'User',
					name: getIdentifier(values.subjects as string) ?? values.subjects,
					apiGroup: group || 'rbac.authorization.k8s.io'
				};
				break;
		}
		return {
			apiVersion: group ? `${group}/${version}` : version,
			kind,
			metadata: { name: values.metadata.name },
			roleRef: {
				apiGroup: group || 'rbac.authorization.k8s.io',
				kind: 'ClusterRole',
				name: values.roleRef.name
			},
			subjects: [subjectEntry]
		};
	});

	// Steps
	const steps = Array.from({ length: 5 }, (_, index) => String(index + 1));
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

	// Fetch ClusterRoles
	let clusterRoleTimer: ReturnType<typeof setTimeout> | null = null;
	function fetchClusterRolesAsEnumerations(
		search: string
	): Promise<{ label: string; value: string }[]> {
		return new Promise((resolve) => {
			if (clusterRoleTimer) clearTimeout(clusterRoleTimer);
			clusterRoleTimer = setTimeout(async () => {
				try {
					const response = await resourceClient.list({
						cluster,
						group: 'rbac.authorization.k8s.io',
						version: 'v1',
						resource: 'clusterroles'
					});
					const roles = response.items
						.map(
							(item) => (item.object as RbacAuthorizationK8SIoV1ClusterRole)?.metadata?.name ?? ''
						)
						.filter((name) => name && name.toLowerCase().startsWith(search.toLowerCase()));
					resolve(roles.map((name) => ({ label: name, value: name })));
				} catch (error) {
					console.error('Error fetching cluster roles:', error);
					resolve([]);
				}
			}, 300);
		});
	}

	// Fetch Users
	interface KeycloakUser {
		id: string;
		username: string;
		email?: string;
		firstName?: string;
		lastName?: string;
	}
	let usernameToIdentifier = $state<Record<string, string>>({});
	let userTimer: ReturnType<typeof setTimeout> | null = null;
	function fetchUsersAsEnumerations(search: string): Promise<{ label: string; value: string }[]> {
		return new Promise((resolve) => {
			if (userTimer) clearTimeout(userTimer);
			userTimer = setTimeout(async () => {
				try {
					const response = await fetch(`/rest/users?search=${encodeURIComponent(search)}`);
					if (response.ok) {
						const fetchedUsers: KeycloakUser[] = await response.json();
						for (const user of fetchedUsers) {
							usernameToIdentifier[user.username] = user.id;
						}
						resolve(
							fetchedUsers.map((user) => ({
								label:
									((user.firstName ?? '') + ' ' + (user.lastName ?? '')).trim() || user.username,
								value: user.username
							}))
						);
					} else {
						console.error('Failed to fetch users:', response.statusText);
						resolve([]);
					}
				} catch (error) {
					console.error('Error fetching users:', error);
					resolve([]);
				}
			}, 300);
		});
	}
	function getIdentifier(username: string): string | undefined {
		return usernameToIdentifier[username];
	}

	const groupOptions = clusterGroupOptions();

	// Derived YAML value
	let value = $derived(stringify(submissionValues));

	// Flag for Dialog
	let isSubmitting = $state(false);
</script>

<Dialog.Root
	bind:open
	onOpenChangeComplete={(isOpen) => {
		if (!isOpen) {
			reset();
		}
	}}
>
	{#if showTrigger}
		<Dialog.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="icon">
					<Plus />
				</Button>
			{/snippet}
		</Dialog.Trigger>
	{/if}
	<Dialog.Content class="max-h-[95vh] min-w-[38vw] overflow-auto">
		<Item.Root class="p-0">
			<Progress value={currentIndex + 1} max={steps.length} />
			<Item.Content class="text-left">
				<Item.Title class="text-xl font-bold">ClusterRoleBinding</Item.Title>
				<Item.Description>{lodash.get(jsonSchema, 'description', '')}</Item.Description>
			</Item.Content>
		</Item.Root>
		<Tabs.Root value={currentStep}>
			<!-- Step 1: Name -->
			<Tabs.Content value={steps[0]}>
				<Form
					schema={{
						...((lodash.get(jsonSchema, 'properties.metadata.properties.name') as Schema) ?? {
							type: 'string'
						}),
						title: 'Name'
					} as Schema}
					uiSchema={{
						'ui:options': {
							translations: {
								submit: 'Next'
							}
						}
					} as UiSchemaRoot}
					initialValue={null as FormValue}
					handleSubmit={{
						posthook: () => {
							handleNext();
						}
					}}
					bind:values={values['metadata']['name']}
				>
					{#snippet actions()}
						<div class="flex w-full items-center justify-end gap-3">
							<SubmitButton />
						</div>
					{/snippet}
				</Form>
			</Tabs.Content>
			<!-- Step 2: ClusterRole -->
			<Tabs.Content value={steps[1]}>
				<Form
					schema={{
						type: 'string',
						title: 'ClusterRole'
					} as Schema}
					uiSchema={{
						'ui:components': {
							stringField: 'enumField',
							selectWidget: ComboboxWidget
						},
						'ui:options': {
							translations: {
								submit: 'Next'
							},
							TailoredComboboxEnumerations: fetchClusterRolesAsEnumerations,
							TailoredComboboxVisibility: 10,
							TailoredComboboxInput: {
								placeholder: 'Select ClusterRole'
							},
							TailoredComboboxEmptyText: 'No ClusterRoles found.'
						}
					} as UiSchemaRoot}
					initialValue={null as FormValue}
					handleSubmit={{
						posthook: () => {
							handleNext();
						}
					}}
					bind:values={values['roleRef']['name']}
				>
					{#snippet actions()}
						<div class="flex w-full items-center justify-between gap-3">
							<Button
								onclick={() => {
									handlePrevious();
								}}
							>
								Previous
							</Button>
							<SubmitButton />
						</div>
					{/snippet}
				</Form>
			</Tabs.Content>
			<!-- Step 3: Subject Kind -->
			<Tabs.Content value={steps[2]}>
				<Form
					schema={{
						type: 'string',
						title: 'Subject Kind',
						enum: ['User', 'Group', 'ServiceAccount']
					} as Schema}
					uiSchema={{
						'ui:components': {
							stringField: 'enumField'
						},
						'ui:options': {
							translations: {
								submit: 'Next'
							}
						}
					} as UiSchemaRoot}
					initialValue={'User' as FormValue}
					handleSubmit={{
						posthook: () => {
							handleNext();
						}
					}}
					bind:values={values['subjectKind']}
				>
					{#snippet actions()}
						<div class="flex w-full items-center justify-between gap-3">
							<Button
								onclick={() => {
									handlePrevious();
								}}
							>
								Previous
							</Button>
							<SubmitButton />
						</div>
					{/snippet}
				</Form>
			</Tabs.Content>
			<!-- Step 4: Subject Details -->
			<Tabs.Content value={steps[3]}>
				{#if values.subjectKind === 'User'}
					<Form
						schema={{
							type: 'string',
							title: 'User'
						} as Schema}
						uiSchema={{
							'ui:components': {
								stringField: 'enumField',
								selectWidget: ComboboxWidget
							},
							'ui:options': {
								translations: {
									submit: 'Next'
								},
								TailoredComboboxEnumerations: fetchUsersAsEnumerations,
								TailoredComboboxVisibility: 10,
								TailoredComboboxInput: {
									placeholder: 'Search user'
								},
								TailoredComboboxEmptyText: 'No users found.'
							}
						} as UiSchemaRoot}
						initialValue={null as FormValue}
						handleSubmit={{
							posthook: () => {
								handleNext();
							}
						}}
						bind:values={values['subjects']}
					>
						{#snippet actions()}
							<div class="flex w-full items-center justify-between gap-3">
								<Button
									onclick={() => {
										handlePrevious();
									}}
								>
									Previous
								</Button>
								<SubmitButton />
							</div>
						{/snippet}
					</Form>
				{:else if values.subjectKind === 'Group'}
					<Form
						schema={{
							type: 'string',
							title: m.cluster_role_binding_group(),
							description: m.cluster_role_binding_group_description()
						} as Schema}
						uiSchema={{
							'ui:components': {
								stringField: 'enumField',
								selectWidget: ComboboxWidget
							},
							'ui:options': {
								translations: {
									submit: 'Next'
								},
								TailoredComboboxEnumerations: groupOptions,
								TailoredComboboxVisibility: 10,
								TailoredComboboxInput: {
									placeholder: m.cluster_role_binding_group_placeholder()
								},
								TailoredComboboxEmptyText: m.grants_none_found()
							}
						} as UiSchemaRoot}
						initialValue={null as FormValue}
						handleSubmit={{
							posthook: () => {
								handleNext();
							}
						}}
						bind:values={values['subjects']}
					>
						{#snippet actions()}
							<div class="flex w-full items-center justify-between gap-3">
								<Button
									onclick={() => {
										handlePrevious();
									}}
								>
									Previous
								</Button>
								<SubmitButton />
							</div>
						{/snippet}
					</Form>
				{:else if values.subjectKind === 'ServiceAccount'}
					<Form
						schema={{
							type: 'object',
							title: 'ServiceAccount',
							required: ['name', 'namespace'],
							properties: {
								name: { type: 'string', title: 'Name' },
								namespace: { type: 'string', title: 'Namespace' }
							}
						} as Schema}
						uiSchema={{
							'ui:options': {
								translations: {
									submit: 'Next'
								}
							}
						} as UiSchemaRoot}
						initialValue={{ name: null, namespace: null } as FormValue}
						handleSubmit={{
							posthook: () => {
								handleNext();
							}
						}}
						bind:values={values['serviceAccount']}
					>
						{#snippet actions()}
							<div class="flex w-full items-center justify-between gap-3">
								<Button
									onclick={() => {
										handlePrevious();
									}}
								>
									Previous
								</Button>
								<SubmitButton />
							</div>
						{/snippet}
					</Form>
				{/if}
			</Tabs.Content>
			<!-- Step 5: Review & Create -->
			<Tabs.Content value={steps[4]} class="min-h-[77vh]">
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

							const isValid = validate(load(value));

							if (!isValid) {
								console.error(`Validation errors: ${JSON.stringify(validate.errors)}`);
								toast.error('Validation failed. Please check the YAML.');
								isSubmitting = false;
								return;
							}

							const name = lodash.get(load(value), 'metadata.name');

							toast.promise(
								async () => {
									const manifest = new TextEncoder().encode(value);

									await resourceClient.create({
										cluster,
										group,
										version,
										resource,
										manifest
									});
								},
								{
									loading: `Creating ClusterRoleBinding ${name}...`,
									success: () => {
										onsuccess?.();
										return `Successfully created ClusterRoleBinding ${name}`;
									},
									error: (error) => {
										console.error(`Failed to create ClusterRoleBinding ${name}:`, error);
										return `Failed to create ClusterRoleBinding ${name}: ${(error as ConnectError).message}`;
									},
									finally() {
										isSubmitting = false;
										open = false;
									}
								}
							);
						}}
					>
						Create
					</Button>
				</div>
			</Tabs.Content>
		</Tabs.Root>
	</Dialog.Content>
</Dialog.Root>
