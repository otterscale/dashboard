<script lang="ts" module>
	/** A line with the time of each value, in Unix milliseconds. */
	export type Trend = { values: number[]; times: number[] };
</script>

<script lang="ts">
	import { mergeProps } from 'bits-ui';

	import * as Tooltip from '$lib/components/ui/tooltip';
	import { getLocale } from '$lib/paraglide/runtime';
	import { cn } from '$lib/utils';

	import { DASH } from './format';

	// A trend line with no axes: the shape of the window, read next to the number beside it.
	// Drawn in `currentColor`, so the caller sets the colour through `class`. Given the time of each
	// value, the pointer picks the nearest one: a dot marks it and a tooltip gives its time and value.
	let {
		values,
		max,
		times,
		ends,
		format = (v: number) => v.toLocaleString(getLocale(), { maximumFractionDigits: 2 }),
		class: className
	}: {
		values: number[];
		/** Fixed top of the scale, e.g. 100 for a percentage; otherwise the series' own peak. */
		max?: number;
		/** When each value was taken (or, with `ends`, where its bucket starts); turns on hover. */
		times?: number[];
		/** Where each value's bucket ends, when a value covers a span rather than an instant. */
		ends?: number[];
		/** A value as the tooltip shows it. */
		format?: (value: number) => string;
		class?: string;
	} = $props();

	const W = 100;
	const H = 20;

	const finite = $derived(values.filter((v) => Number.isFinite(v)));
	const top = $derived(Math.max(max ?? 0, ...finite, 1e-9));
	const y = (v: number) => H - 1 - (Math.max(0, Number.isFinite(v) ? v : 0) / top) * (H - 2);

	const path = $derived.by(() => {
		if (finite.length < 2) return '';
		const step = W / (values.length - 1);
		return values
			.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(2)},${y(v).toFixed(2)}`)
			.join(' ');
	});

	const hoverable = $derived(!!path && times?.length === values.length);

	let index = $state<number | undefined>(undefined);
	let dot = $state<HTMLElement | null>(null);
	const last = $derived(values.length - 1);

	function pick(event: PointerEvent) {
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const x = box.width ? (event.clientX - box.left) / box.width : 1;
		index = Math.min(last, Math.max(0, Math.round(x * last)));
	}

	const DAY = 86_400_000;
	function when(i: number): string {
		const locale = getLocale();
		const day = (t: number) =>
			new Date(t).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
		const time = (t: number) =>
			new Date(t).toLocaleTimeString(locale, {
				hour: '2-digit',
				minute: '2-digit',
				hourCycle: 'h23'
			});
		const from = times![i];
		const to = ends?.[i];
		const midnight = (t: number) => {
			const d = new Date(t);
			return d.getHours() === 0 && d.getMinutes() === 0;
		};
		if (to === undefined) {
			// Points a day or more apart are days; closer ones are times of day.
			const gap = values.length > 1 ? Math.abs(times![1] - times![0]) : 0;
			return gap >= DAY && midnight(from) ? day(from) : `${day(from)} ${time(from)}`;
		}
		if (midnight(from) && midnight(to)) {
			return to - from <= DAY ? day(from) : `${day(from)} – ${day(to - 1)}`;
		}
		if (new Date(from).toDateString() === new Date(to).toDateString() || midnight(to)) {
			return `${day(from)} ${time(from)}–${time(to)}`;
		}
		return `${day(from)} ${time(from)} – ${day(to)} ${time(to)}`;
	}
</script>

{#snippet line(cls: string | undefined)}
	<svg
		viewBox="0 0 {W} {H}"
		preserveAspectRatio="none"
		class={cn('h-5 w-full overflow-visible text-muted-foreground', cls)}
		aria-hidden="true"
	>
		{#if path}
			<path
				d={path}
				fill="none"
				stroke="currentColor"
				stroke-width="1.25"
				vector-effect="non-scaling-stroke"
				stroke-linejoin="round"
			/>
		{:else}
			<line
				x1="0"
				x2={W}
				y1={H - 1}
				y2={H - 1}
				stroke="currentColor"
				stroke-opacity="0.35"
				vector-effect="non-scaling-stroke"
			/>
		{/if}
	</svg>
{/snippet}

{#if hoverable}
	<!-- The tooltip anchors on the dot, so it follows the pointer along the line. -->
	<Tooltip.Root disableHoverableContent>
		<Tooltip.Trigger tabindex={-1}>
			{#snippet child({ props })}
				<span
					{...mergeProps(props, {
						onpointermove: pick,
						onpointerleave: () => (index = undefined)
					})}
					class={cn('relative block h-5 w-full cursor-crosshair', className)}
				>
					{@render line('size-full')}
					<span
						bind:this={dot}
						class={cn(
							'pointer-events-none absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground',
							index === undefined && 'opacity-0'
						)}
						style:left="{((index ?? last) / Math.max(1, last)) * 100}%"
						style:top="{(y(values[index ?? last]) / H) * 100}%"
						aria-hidden="true"
					></span>
				</span>
			{/snippet}
		</Tooltip.Trigger>
		{#if index !== undefined}
			<Tooltip.Content customAnchor={dot} sideOffset={6} class="flex-col items-start gap-0.5">
				<span class="opacity-70">{when(index)}</span>
				<span class="font-medium tabular-nums">
					{Number.isFinite(values[index]) ? format(values[index]) : DASH}
				</span>
			</Tooltip.Content>
		{/if}
	</Tooltip.Root>
{:else}
	{@render line(className)}
{/if}
