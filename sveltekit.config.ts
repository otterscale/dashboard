import adapter from '@sveltejs/adapter-node';
import type { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { mdsvex } from 'mdsvex';

// SvelteKit 3 takes its options through the `sveltekit(...)` plugin; there is no svelte.config.js.
// They live here so that vite.config.ts and eslint.config.js read the same ones.
export const sveltekitConfig: NonNullable<Parameters<typeof sveltekit>[0]> = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: [vitePreprocess(), mdsvex()],
	extensions: ['.svelte', '.svx'],
	adapter: adapter(),
	// SvelteKit 3 no longer generates `$lib`. The whole codebase, and the EE overlay resolver,
	// import through it, so it is kept as an alias.
	alias: {
		$lib: 'src/lib'
	},
	version: {
		name: process.env.VERSION || 'devel'
	}
};
