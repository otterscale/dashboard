<script lang="ts">
	import type { FormState, FormValue, Schema, UiSchemaRoot } from '@sjsf/form';
	import { getValueSnapshot, SubmitButton } from '@sjsf/form';
	import lodash from 'lodash';

	import Form from '$lib/components/dynamic-form/form.svelte';
	import { grantNamesOnce } from '$lib/components/dynamic-form/grant-options';
	import ComboboxWidget from '$lib/components/dynamic-form/widgets/combobox.svelte';
	import RoleComboboxWidget from '$lib/components/dynamic-form/widgets/role-combobox.svelte';
	import Button from '$lib/components/ui/button/button.svelte';
	import { m } from '$lib/messages';
	import type { WorkspaceGroup } from '$lib/workspace-access';

	let {
		schema: workspaceSchema,
		groups,
		onprevious,
		onsubmit
	}: {
		schema: Schema;
		/** The groups to start from. */
		groups: WorkspaceGroup[];
		onprevious: () => void;
		onsubmit: (groups: WorkspaceGroup[]) => void;
	} = $props();

	const groupsSchema = $derived(
		lodash.get(workspaceSchema, 'properties.spec.properties.groups') as Schema
	);
	const itemSchema = $derived(groupsSchema.items as Schema);

	let form = $state<FormState<FormValue> | null>(null);

	const grantNames = grantNamesOnce();

	// One grant has one role in a workspace, so a name that is taken is not offered again.
	async function grantOptions() {
		const rows = form ? (getValueSnapshot(form) as Partial<WorkspaceGroup>[] | undefined) : [];
		const taken = new Set(rows?.map((row) => row?.subject));
		return (await grantNames())
			.filter((name) => !taken.has(name))
			.map((name) => ({ id: name, label: name, value: name, disabled: false }));
	}
</script>

<Form
	bind:reference={form}
	schema={{
		...lodash.omit(groupsSchema, 'items', 'description'),
		title: m.workspace_groups_title(),
		description: m.workspace_groups_description(),
		items: {
			...lodash.omit(itemSchema, 'properties', 'description'),
			properties: {
				subject: {
					...lodash.omit(lodash.get(itemSchema, 'properties.subject') as Schema, 'description'),
					title: m.workspace_group_grant()
				},
				role: {
					...lodash.omit(lodash.get(itemSchema, 'properties.role') as Schema, 'description'),
					title: m.workspace_group_role()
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
			subject: {
				'ui:components': {
					stringField: 'enumField',
					selectWidget: ComboboxWidget
				},
				'ui:options': {
					TailoredComboboxEnumerations: grantOptions,
					TailoredComboboxVisibility: 10,
					TailoredComboboxInput: {
						placeholder: m.workspace_select_grant()
					},
					TailoredComboboxEmptyText: m.grants_none_found()
				}
			},
			role: {
				'ui:components': {
					stringField: 'enumField',
					selectWidget: RoleComboboxWidget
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
