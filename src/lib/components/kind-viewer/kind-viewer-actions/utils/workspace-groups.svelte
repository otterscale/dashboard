<script lang="ts">
	import type { FormState, FormValue, Schema, UiSchemaRoot } from '@sjsf/form';
	import { getValueSnapshot, setValue, SubmitButton } from '@sjsf/form';
	import lodash from 'lodash';
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	import Form from '$lib/components/dynamic-form/form.svelte';
	import { findGroup, groupProblem } from '$lib/components/dynamic-form/widgets/group-combobox';
	import GroupComboboxWidget from '$lib/components/dynamic-form/widgets/group-combobox.svelte';
	import RoleComboboxWidget from '$lib/components/dynamic-form/widgets/role-combobox.svelte';
	import Button from '$lib/components/ui/button/button.svelte';
	import type { GroupRef } from '$lib/groups';
	import { m } from '$lib/messages';
	import { nameGroup, type WorkspaceGroup } from '$lib/workspace-access';

	let {
		schema: workspaceSchema,
		groups,
		onprevious,
		onsubmit
	}: {
		schema: Schema;
		groups: WorkspaceGroup[];
		onprevious: () => void;
		onsubmit: (groups: WorkspaceGroup[]) => void;
	} = $props();

	const groupsSchema = $derived(
		lodash.get(workspaceSchema, 'properties.spec.properties.groups') as Schema
	);
	const itemSchema = $derived(groupsSchema.items as Schema);
	const subjectSchema = $derived(lodash.get(itemSchema, 'properties.subject') as Schema);
	const roleSchema = $derived(lodash.get(itemSchema, 'properties.role') as Schema);
	const nameSchema = $derived(lodash.get(itemSchema, 'properties.name') as Schema);

	let form = $state<FormState<FormValue> | null>(null);
	const rows = () =>
		((form && getValueSnapshot(form)) ?? []) as unknown as Partial<WorkspaceGroup>[];

	/** What Keycloak said about a group, by id: null once it is gone, nothing while unknown. */
	const known = new SvelteMap<string, GroupRef | null>();

	function show(group: GroupRef) {
		known.set(group.id, group);
		const named = nameGroup(rows(), group);
		if (form && !lodash.isEqual(named, rows())) setValue(form, named as unknown as FormValue);
	}

	async function lookUp(id: string) {
		try {
			const group = await findGroup(id);
			if (group) show(group);
			else known.set(id, null);
		} catch (error) {
			console.error(`Failed to look up the group ${id}, so its stored name is shown:`, error);
		}
	}
	onMount(() => groups.forEach(({ subject }) => void lookUp(subject)));
</script>

<Form
	bind:reference={form}
	schema={{
		...lodash.omit(groupsSchema, 'items'),
		title: m.workspace_groups_title(),
		description: m.workspace_groups_description(),
		items: {
			...lodash.omit(itemSchema, 'properties', 'description'),
			properties: {
				subject: {
					...subjectSchema,
					title: m.workspace_group_identifier(),
					description: m.workspace_group_identifier_description()
				},
				role: { ...roleSchema, title: m.role() },
				name: {
					...nameSchema,
					title: m.workspace_group_name(),
					description: m.workspace_group_name_description(),
					readOnly: true
				}
			}
		}
	} as Schema}
	uiSchema={{
		'ui:options': {
			itemTitle: () => m.workspace_group(),
			translations: {
				submit: m.next(),
				'add-array-item': m.workspace_add_group()
			}
		},
		items: {
			'ui:options': {
				layouts: {
					'object-properties': {
						class: 'grid grid-cols-2 gap-3'
					}
				}
			},
			name: {
				'ui:options': {
					layouts: {
						'field-content': {
							class:
								'[&_input]:read-only:bg-muted [&>input]:read-only:focus-visible:ring-0 [&_input]:read-only:focus-visible:ring-offset-0 [&_input]:read-only:focus-visible:border-input [&_input]:read-only:read-only:cursor-default'
						}
					},
					shadcn4Text: {
						placeholder: m.workspace_group_name_placeholder()
					}
				}
			},
			role: {
				'ui:components': {
					stringField: 'enumField',
					selectWidget: RoleComboboxWidget
				}
			},
			subject: {
				'ui:components': {
					stringField: 'enumField',
					selectWidget: GroupComboboxWidget
				},
				'ui:options': {
					TailoredGroupComboboxOnSelect: show,
					TailoredGroupComboboxTaken: () => rows().map((row) => row?.subject),
					TailoredGroupComboboxProblem: (id: string) => groupProblem(known.get(id))
				}
			}
		}
	} as UiSchemaRoot}
	initialValue={groups as unknown as FormValue}
	handleSubmit={{
		posthook: (submitted: FormState<FormValue>) => {
			onsubmit((getValueSnapshot(submitted) ?? []) as unknown as WorkspaceGroup[]);
		}
	}}
>
	{#snippet actions()}
		<div class="flex w-full items-center justify-between gap-3">
			<Button onclick={onprevious}>{m.previous()}</Button>
			<SubmitButton />
		</div>
	{/snippet}
</Form>
