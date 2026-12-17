<script lang="ts">
	import type { WithChildren } from 'bits-ui';
	import { untrack } from 'svelte';
	import { Z } from 'zero-svelte';
	import { trace, SpanStatusCode } from '@opentelemetry/api';
	import { PUBLIC_SERVER, PUBLIC_QUERY_URL } from '$app/env/public';
	import { mutators } from '#lib/zero/mutators.js';
	import { schema, type Schema } from '#lib/zero/schema.js';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import AppSidebar from '#lib/components/layout/app-sidebar.svelte';
	import AppBreadcrumb from '#lib/components/layout/app-breadcrumb.svelte';
	import CommandPalette from '#lib/components/layout/command-palette.svelte';
	import BottomNav from '#lib/components/layout/bottom-nav.svelte';
	import LoadingProvider from '#lib/components/loading-provider.svelte';
	import { setupAppShortcuts } from '#lib/hooks/use-keyboard-shortcuts.svelte.js';
	import type { LayoutData } from './$types';
	import { set_z } from '#lib/z.svelte.js';
	import { queries } from '#lib/zero/queries.js';

	const tracer = trace.getTracer('refinery-zero-client');

	let { data, children }: WithChildren<{ data: LayoutData }> = $props();
	const initialUserId = untrack(() => data.user.id);

	let syncBlocked = $state(false);
	const z = set_z(
		new Z<Schema>({
			userID: initialUserId,
			server: PUBLIC_SERVER!,
			queryURL: PUBLIC_QUERY_URL!,
			schema,
			mutators,
			context: {
				userID: initialUserId
			},
			onUpdateNeeded: (reason) => reportSyncError('update_needed', reason.type),
			onClientStateNotFound: () => reportSyncError('client_state_not_found')
		})
	);

	// Other tabs and accounts may still have unsent edits. Keep the editor mounted
	// so even a draft inside the autosave debounce is available to copy.
	function reportSyncError(errorType: string, reason?: string) {
		if (syncBlocked) return;
		syncBlocked = true;
		console.warn('[Zero] Sync interrupted', errorType, reason);
		tracer.startActiveSpan('zero.sync_error', (span) => {
			span.setAttribute('zero.error_type', errorType);
			span.setAttribute('user.id', initialUserId);
			if (reason) span.setAttribute('zero.error_reason', reason);
			span.setStatus({ code: SpanStatusCode.ERROR, message: errorType });
			span.end();
		});
	}

	// Preload core queries and store promises for LoadingProvider
	const preloads = [
		z.preload(queries.allIdeas()),
		z.preload(queries.userSettings()),
		z.preload(queries.allArtifacts())
	];

	// Monitor Zero connection state for sync errors
	$effect(() => {
		const state = z.connectionState;
		if (state.name === 'error') {
			reportSyncError('connection_error', state.reason);
		} else if (state.name === 'disconnected' && state.reason?.includes('unexpected base cookie')) {
			reportSyncError('unexpected_base_cookie', state.reason);
		} else if (state.name === 'connected') {
			syncBlocked = false;
		}
	});

	let commandPaletteOpen = $state(false);
	const shortcuts = setupAppShortcuts();
</script>

<svelte:window onkeydown={shortcuts.handleKeydown} />

{#if syncBlocked}
	<div
		role="alert"
		class="fixed inset-x-0 top-0 z-50 bg-destructive p-3 text-center text-sm text-white"
	>
		Sync interrupted. Copy any unsynced edits before refreshing this page.
	</div>
{/if}

<LoadingProvider {preloads}>
	<Sidebar.Provider>
		<CommandPalette bind:open={commandPaletteOpen} isSuperAdmin={data.user.isSuperAdmin} />
		<AppSidebar user={data.user} />
		<Sidebar.Inset class="pb-16 md:pb-0">
			<header
				class="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4"
			>
				<Sidebar.Trigger class="-ml-1" />
				<Separator orientation="vertical" class="mr-2 h-4" />
				<AppBreadcrumb />
				<button
					class="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-md focus-ring text-muted-foreground transition-calm hover:bg-accent/15 md:hidden"
					onclick={() => (commandPaletteOpen = true)}
					aria-label="Open command palette"
					type="button"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						width="20"
						height="20"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<circle cx="11" cy="11" r="8"></circle>
						<path d="m21 21-4.3-4.3"></path>
					</svg>
				</button>
			</header>
			{@render children?.()}
		</Sidebar.Inset>
		<BottomNav />
	</Sidebar.Provider>
</LoadingProvider>
