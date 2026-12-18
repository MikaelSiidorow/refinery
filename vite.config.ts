import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import devtoolsJson from 'vite-plugin-devtools-json';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import lucidePreprocess from 'vite-plugin-lucide-preprocess';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(
	readFileSync(new URL('./package.json', import.meta.url), 'utf-8')
) as {
	version: string;
};

function getBuildMetadata() {
	const env = process.env;

	// Try git first, fall back to GitHub Actions env vars
	let commitSha = env.GITHUB_SHA ?? 'unknown';
	let commitShort = commitSha.slice(0, 7);
	let branch = env.GITHUB_REF_NAME ?? env.GITHUB_HEAD_REF ?? 'unknown';
	let isDirty = false;

	try {
		commitSha = execSync('git rev-parse HEAD', { encoding: 'utf-8' }).trim();
		commitShort = execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim();
		// In detached HEAD (CI), this fails - use env var fallback
		try {
			branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8' }).trim();
			if (branch === 'HEAD') branch = env.GITHUB_REF_NAME ?? env.GITHUB_HEAD_REF ?? 'detached';
		} catch {
			branch = env.GITHUB_REF_NAME ?? env.GITHUB_HEAD_REF ?? 'unknown';
		}
		isDirty = execSync('git status --porcelain', { encoding: 'utf-8' }).trim().length > 0;
	} catch {
		// Git not available, use env vars (already set above)
	}

	return {
		buildTime: new Date().toISOString(),
		commitSha,
		commitShort,
		branch,
		isDirty
	};
}

const meta = getBuildMetadata();
const appVersion = packageJson.version;

const sync = process.env.REFINERY_SYNC ?? 'zero';
if (sync !== 'zero' && sync !== 'hirsi') throw new Error('Expected REFINERY_SYNC=zero or hirsi');

export default defineConfig({
	resolve: {
		alias:
			sync === 'hirsi'
				? {
						'hirsi-client/definitions': fileURLToPath(
							new URL('./pilot/.hirsi/dist/src/definitions.js', import.meta.url)
						),
						'hirsi-client/server': fileURLToPath(
							new URL('./pilot/.hirsi/dist/src/server.js', import.meta.url)
						),
						'#lib/sync-writes.server.js': fileURLToPath(
							new URL('./pilot/writes.server.ts', import.meta.url)
						),
						'#lib/sync-queries.server.js': fileURLToPath(
							new URL('./pilot/queries.server.ts', import.meta.url)
						),
						'#lib/sync-client.js': fileURLToPath(
							new URL('./pilot/client.svelte.ts', import.meta.url)
						)
					}
				: {}
	},
	worker: { format: 'es' },
	plugins: [
		lucidePreprocess(),
		tailwindcss(),
		sveltekit({
			// Consult https://svelte.dev/docs/kit/integrations
			// for more information about preprocessors
			preprocess: vitePreprocess(),
			compilerOptions: { experimental: { async: true } },
			adapter: adapter({
				// Output directory for production build
				out: 'build',

				// Precompress files using gzip and brotli
				precompress: true,

				// Environment variable prefix
				envPrefix: ''
			}),
			experimental: { remoteFunctions: true },
			tracing: { server: true }
		}),
		sync === 'hirsi' && {
			name: 'check-hirsi-build',
			generateBundle(_, bundle) {
				const browser = this.environment.name === 'client';
				if (!browser && this.environment.name !== 'ssr') return;
				const ids = Object.values(bundle).flatMap((chunk) =>
					chunk.type === 'chunk' ? chunk.moduleIds : []
				);
				const blocked = ids.find(
					(id) =>
						/node_modules\/(?:@rocicorp\/zero|zero-svelte|drizzle-zero)\//.test(id) ||
						(browser && /node_modules\/drizzle-orm\/|src\/lib\/server\/db\//.test(id))
				);
				if (blocked) this.error('Unexpected dependency in Hirsi build: ' + blocked);
				const entry = browser ? '/pilot/client.svelte.ts' : '/pilot/writes.server.ts';
				if (!ids.some((id) => id.endsWith(entry))) this.error('Missing Hirsi module: ' + entry);
				console.log(browser ? 'Hirsi browser bundle verified' : 'Hirsi server bundle verified');
			}
		},
		devtoolsJson()
	],
	define: {
		__HIRSI__: JSON.stringify(sync === 'hirsi'),
		__APP_VERSION__: JSON.stringify(appVersion),
		__BUILD_TIME__: JSON.stringify(meta.buildTime),
		__COMMIT_SHA__: JSON.stringify(meta.commitSha),
		__COMMIT_SHORT__: JSON.stringify(meta.commitShort),
		__BRANCH__: JSON.stringify(meta.branch),
		__IS_DIRTY__: JSON.stringify(meta.isDirty)
	},
	server: {
		host: '127.0.0.1',
		port: 5173,
		strictPort: true
	},
	ssr: {
		noExternal: ['svelte-sonner']
	}
});
