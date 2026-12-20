export interface FeatureDescription {
	/** Two or three words, after llm-d's own names, for the stat cell's value. */
	label: string;
	/** What the combination does; shown only in the cell's tooltip. */
	description: string;
	/** The one-line recommendation; shown only in the cell's tooltip. */
	suitedFor: string;
}

export function describeFeatures(kvOffload: boolean, routing: boolean): FeatureDescription {
	if (kvOffload && routing) {
		return {
			label: 'Complex',
			description:
				'Each replica keeps the KV cache evicted from GPU memory in host memory and on disk, and loads it back instead of computing it again. The router sends each request to the replica that reports the longest cached prefix of its prompt, load permitting.',
			suitedFor: 'Suits several replicas serving long multi-turn or agentic sessions.'
		};
	} else if (kvOffload) {
		return {
			label: 'KV-Cache Management',
			description:
				'Each replica keeps the KV cache evicted from GPU memory in host memory and on disk, and loads it back when a request reuses the prefix instead of computing its prefill again. The router still estimates which replica caches a prefix.',
			suitedFor:
				'Suits multi-turn and agentic sessions whose long, repeated prefixes outgrow GPU memory.'
		};
	} else if (routing) {
		return {
			label: 'Intelligent Routing',
			description:
				'The replicas publish their KV cache events to the router, so it routes on what each one really caches instead of an estimate: a request goes to the replica caching the longest prefix of its prompt, load permitting. A tokenizer renders every prompt before it is routed.',
			suitedFor:
				'Suits several replicas under heavy or mixed traffic, where the KV cache turns over quickly.'
		};
	} else {
		return {
			label: 'Baseline',
			description:
				'The KV cache stays in GPU memory: a prefix evicted from it is computed again. The router balances the replicas by load and by its own estimate of the prefixes each one caches.',
			suitedFor: 'Suits simple, uniform traffic whose shared prefixes fit in GPU memory.'
		};
	}
}
