import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// BASE_PATH serves the app from a subfolder, e.g. /frame.world on GitHub Pages.
const configuredBase = (process.env.BASE_PATH ?? '').replace(/^\/+|\/+$/g, '');
const base: '' | `/${string}` = configuredBase ? `/${configuredBase}` : '';

export default defineConfig({
  plugins: [sveltekit({ adapter: adapter(), paths: { base, relative: true } })],
  // Linked checkouts bring their own node_modules: everything must share one Svelte and one Keyflow.
  resolve: { dedupe: ['svelte', '@legitminh/keyflow'] },
  // visual.editor ships TypeScript sources; let Vite compile them like app code.
  optimizeDeps: { exclude: ['visual.editor', '@legitminh/keyflow'] },
  server: { fs: { allow: ['.', '../../Projects/keyflow-world', '../../Projects/productivity/visual.editor-world'] } }
});
