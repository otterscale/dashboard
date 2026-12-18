<script lang="ts" module>
	import type { JsonValue } from '@bufbuild/protobuf';

	export type QuantityType = 'discrete' | 'continuous';

	/** Binary suffixes understood as the base unit of a discrete scalar. */
	export type BinaryBaseUnit = 'Ki' | 'Mi' | 'Gi' | 'Ti' | 'Pi' | 'Ei';

	export type QuantityMetadata = {
		type: QuantityType;
		/**
		 * Unit the raw scalar counts in. Defaults to bytes. Set when the source value
		 * is expressed in a binary unit, e.g. `nvidia.com/gpumem` is measured in `Mi`,
		 * so a value of `2400000` means 2400000 MiB, not bytes.
		 */
		baseUnit?: BinaryBaseUnit;
	};
</script>

<script lang="ts">
	import { type Column, type Row } from '@tanstack/table-core';

	import * as Tooltip from '$lib/components/ui/tooltip/index.js';

	import { formatWithBinarySuffix, quantityToBytes } from '../utils';

	let {
		row,
		column,
		metadata
	}: {
		row: Row<Record<string, JsonValue>>;
		column: Column<Record<string, JsonValue>>;
		metadata: QuantityMetadata;
	} = $props();

	// Validate once at init, metadata is set by table config and never mutates
	// svelte-ignore state_referenced_locally
	if (!metadata) {
		throw Error(`Expected metadata of ${column.id} for QuantityCell, but got metadata:`, metadata);
	}

	const data = $derived(row.original[column.id] ? String(row.original[column.id]) : undefined);
</script>

{#if data}
	{#if metadata.type === 'continuous'}
		<!-- Continuous quantity in Kubernetes: integer without unit  -->
		<!--
			Shown as stored, so its length is whatever the resource holds.
			Truncate it like a text cell, or a long value runs over the next column.
		-->
		<Tooltip.Root>
			<Tooltip.Trigger class="block w-full truncate text-right">
				{data}
			</Tooltip.Trigger>
			<Tooltip.Content class="max-w-sm break-all">{data}</Tooltip.Content>
		</Tooltip.Root>
	{:else if metadata.type === 'discrete'}
		<!-- Discrete quantity in Kubernetes: integer with optional binary prefix  -->
		{@const { value, unit } = formatWithBinarySuffix(quantityToBytes(data, metadata.baseUnit))}
		{`${Number(value.toFixed(2))} ${unit}`}
	{/if}
{/if}
