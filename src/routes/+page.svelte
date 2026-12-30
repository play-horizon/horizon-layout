<!--
@component
The demo and documentation site of horizon-layout, prerendered for GitHub Pages: a sidebar of
options (theme, persistence, pages, layout props, keyboard bindings) beside the main HorizonLayout,
whose pages (`pages.ts`) show the library's docs and a nested layout. Persistence, the keyboard
actions, docking a floating group and the popout bookkeeping live in their own modules.
-->
<script lang="ts">
	import HorizonLayout from '#lib/HorizonLayout.svelte';
	import type { Id, KeyboardShortcut, LayoutConfig, Modifier, View } from '#lib/types.js';
	import '#lib/horizon-layout.css';
	import './demo-themes.css';
	import { SvelteMap } from 'svelte/reactivity';
	import { createRawSnippet, mount, onMount, tick, unmount } from 'svelte';
	import { cloneConfig, floatView, removeView, validateConfig } from '#lib/utils.js';
	import { themes, themeClassMap } from './themes.js';
	import DemoPage from './DemoPage.svelte';
	import NestedDemo from './NestedDemo.svelte';
	import KeyboardControlsEditor from './KeyboardControls.svelte';
	import type { ActionId } from './KeyboardControls.svelte';
	import LayoutOptions from './LayoutOptions.svelte';
	import { ratioFormats, type RatioFormat } from './ratio-formats.js';
	import { translations } from './translations.js';
	import IconButton from './IconButton.svelte';
	import CloseIcon from '~icons/mingcute/close-line';
	import FloatIcon from '~icons/mingcute/miniplayer-line';
	import MaximizeIcon from '~icons/mingcute/fullscreen-line';
	import PopoutIcon from '~icons/mingcute/external-link-line';
	import DockIcon from '~icons/mingcute/arrow-to-down-line';
	import { defaultConfig, defaultPages, highestPageNumber, type DemoPageDef } from './pages.js';
	import { lastTabGroup } from './layout-tree.js';
	import { DEFAULT_CONSTRAINTS } from './constraints.js';
	import { dockAtEnd, floatingGroupOf, focusTabListOf } from './dock.js';
	import { PopoutOrigins } from './popout-origins.js';
	import {
		buildKeyboardControls,
		defaultBindings,
		isDefaultBindings,
		type DemoLayout
	} from './keyboard-actions.js';
	import { clearDemoState, loadDemoState, saveDemoState, type DemoState } from './persistence.js';

	let pages = $state<DemoPageDef[]>([]);
	let nextPageNumber = 1;

	let config: LayoutConfig = $state(defaultConfig());

	let mainTheme = $state(themes[0]!.id);

	let showSplitRatio = $state(true);
	let disableResizeSplits = $state(false);
	let disableDragAndDrop = $state(false);
	let hideTabBar = $state(false);
	let skipValidation = $state(false);
	let minWidthRatio: number = $state(DEFAULT_CONSTRAINTS.minWidthRatio);
	let minHeightRatio: number = $state(DEFAULT_CONSTRAINTS.minHeightRatio);
	let maxDepth: number = $state(DEFAULT_CONSTRAINTS.maxDepth);
	let ratioFormat = $state<RatioFormat>('percent');

	/** Whether the layout, pages, theme, options and keyboard bindings persist in localStorage. */
	let persistLayout = $state(false);

	let horizonLayout = $state<ReturnType<typeof HorizonLayout>>();
	let restoreLayoutButton = $state<HTMLButtonElement>();

	async function maximizeView(viewId: Id) {
		config.maximizedView = viewId;
		await tick();
		restoreLayoutButton?.focus();
	}

	async function restoreMaximizedView() {
		const view = config.maximizedView;
		if (view === undefined) return;
		config.maximizedView = undefined;
		await horizonLayout?.focusView(view);
	}

	let formatRatio = $derived(ratioFormats[ratioFormat].format);
	let formatRatioForAria = $derived(ratioFormats[ratioFormat].aria);

	function pageSnippet(page: DemoPageDef) {
		return createRawSnippet(() => ({
			render: () =>
				`<div style="width:100%;height:100%;display:flex;flex-direction:column;"></div>`,
			setup: (element) => {
				const handle =
					page.kind === 'nested'
						? mount(NestedDemo, { target: element })
						: mount(DemoPage, {
								target: element,
								props: { kind: page.kind, title: page.title, config: () => config }
							});
				return () => {
					void unmount(handle as Parameters<typeof unmount>[0]);
				};
			}
		}));
	}

	function viewOf(page: DemoPageDef): View {
		return {
			title: page.title,
			snippet: pageSnippet(page),
			tabControls: [floatButton, popoutButton, closeButton]
		};
	}

	// Changed entry by entry, so a page keeps its snippet while others come and go: a new snippet
	// would remount its panel, and the nested layout would lose its own state.
	const views = new SvelteMap<Id, View>();

	function setPages(list: DemoPageDef[]) {
		pages = list;
		views.clear();
		for (const page of list) views.set(page.id, viewOf(page));
	}

	setPages(defaultPages());

	function addPage() {
		const page: DemoPageDef = {
			id: `page-${nextPageNumber}`,
			title: `Page ${nextPageNumber}`,
			kind: 'blank'
		};
		nextPageNumber += 1;
		pages = [...pages, page];
		views.set(page.id, viewOf(page));
		if (config.root) {
			const group = lastTabGroup(config.root);
			group.tabs.push(page.id);
			group.activeTabIndex = group.tabs.length - 1;
		} else {
			config.root = { tabs: [page.id], activeTabIndex: 0 };
		}
	}

	function removePage(id: Id) {
		const def = pages.find((p) => p.id === id);
		if (!def || def.persistent) return;
		removeView(config, id);
		pages = pages.filter((p) => p.id !== id);
		views.delete(id);
		forgetBlockedPopout(id);
	}

	// Floats a view in front of the others, each new one a little lower and to the right.
	function float(viewId: Id) {
		const offset = 24 * (config.floating?.length ?? 0);
		floatView(config, viewId, { x: 80 + offset, y: 60 + offset, width: 380, height: 260 });
	}

	const popoutOrigins = new PopoutOrigins();

	/** The views whose popout the browser blocked, each named until it is popped out again. */
	let blockedPopouts = $state<Id[]>([]);

	function forgetBlockedPopout(viewId: Id) {
		blockedPopouts = blockedPopouts.filter((id) => id !== viewId);
	}

	function popOut(viewId: Id) {
		forgetBlockedPopout(viewId);
		popoutOrigins.popOut(config, viewId);
	}

	// The default layout and the default constraints, which it meets: constraints changed since
	// (a larger minimum, a smaller depth) could make it invalid.
	function resetLayout() {
		setPages(defaultPages());
		({ minWidthRatio, minHeightRatio, maxDepth } = DEFAULT_CONSTRAINTS);
		config = defaultConfig();
		nextPageNumber = 1;
		popoutOrigins.clear();
		blockedPopouts = [];
	}

	/** Puts a popped-out view back where `popOut` found it. */
	function restorePoppedOutView(viewId: Id) {
		popoutOrigins.restore(config, viewId, (candidate) => {
			try {
				validateConfig(candidate, views, { minWidthRatio, minHeightRatio, maxDepth });
				return true;
			} catch {
				return false;
			}
		});
	}

	function onPopoutClose(viewId: Id) {
		restorePoppedOutView(viewId);
	}

	function onPopoutBlocked(viewId: Id) {
		restorePoppedOutView(viewId);
		forgetBlockedPopout(viewId);
		blockedPopouts.push(viewId);
	}

	let kbBindings = $state<Record<ActionId, KeyboardShortcut>>(structuredClone(defaultBindings));

	function onBindingChanged(action: ActionId, binding: { modifier: string; key: string }) {
		const key = binding.key.trim();
		kbBindings[action] = {
			modifier: (binding.modifier || undefined) as Modifier | undefined,
			key: key || defaultBindings[action].key
		};
	}

	function resetBindings() {
		kbBindings = structuredClone(defaultBindings);
	}

	// What the demo's keyboard actions read when they run: the live config and options.
	const layout: DemoLayout = {
		get config() {
			return config;
		},
		get minWidthRatio() {
			return minWidthRatio;
		},
		get minHeightRatio() {
			return minHeightRatio;
		},
		get maxDepth() {
			return maxDepth;
		}
	};

	// The library's built-in controls until a binding is changed; this demo's own after that.
	let keyboardControls = $derived(
		isDefaultBindings(kbBindings) ? {} : buildKeyboardControls(kbBindings, layout)
	);

	function currentState(): DemoState {
		return {
			config: cloneConfig(config),
			pages: $state.snapshot(pages),
			theme: mainTheme,
			showSplitRatio,
			disableResizeSplits,
			disableDragAndDrop,
			hideTabBar,
			skipValidation,
			minWidthRatio,
			minHeightRatio,
			maxDepth,
			ratioFormat,
			bindings: $state.snapshot(kbBindings)
		};
	}

	function applyState(state: DemoState) {
		config = state.config;
		setPages(state.pages);
		nextPageNumber = highestPageNumber(state.pages) + 1;
		mainTheme = state.theme;
		showSplitRatio = state.showSplitRatio;
		disableResizeSplits = state.disableResizeSplits;
		disableDragAndDrop = state.disableDragAndDrop;
		hideTabBar = state.hideTabBar;
		skipValidation = state.skipValidation;
		minWidthRatio = state.minWidthRatio;
		minHeightRatio = state.minHeightRatio;
		maxDepth = state.maxDepth;
		ratioFormat = state.ratioFormat;
		kbBindings = structuredClone(state.bindings);
	}

	function setPersist(enabled: boolean) {
		persistLayout = enabled;
		if (!enabled) clearDemoState();
	}

	// Writes the state to storage, an external system, a moment after its last change while
	// saving is on; it sets no state. The cleanup drops the pending write when the state changes
	// again or saving is turned off.
	$effect(() => {
		if (!persistLayout) return;
		const state = currentState();
		const timer = setTimeout(() => saveDemoState(state), 250);
		return () => clearTimeout(timer);
	});

	// Read once hydrated, not while the script first runs: the prerendered page holds the default
	// state, which hydration must find again, and storage and matchMedia exist only in the browser.
	// A saved theme wins; otherwise the first visit follows the system's light or dark preference.
	onMount(() => {
		const saved = loadDemoState();
		if (saved) {
			persistLayout = true;
			applyState(saved);
			return;
		}
		mainTheme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
	});
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape' && !event.defaultPrevented && config.maximizedView) {
			void restoreMaximizedView();
		}
	}}
/>

{#snippet floatButton(viewId: Id)}
	{#if !config.floating?.some((group) => group.tabs.length === 1 && group.tabs[0] === viewId)}
		<IconButton icon={FloatIcon} label="Float" onclick={() => float(viewId)} />
	{/if}
{/snippet}

{#snippet popoutButton(viewId: Id)}
	<IconButton icon={PopoutIcon} label="Pop out" onclick={() => popOut(viewId)} />
{/snippet}

{#snippet closeButton(viewId: Id)}
	{#if !pages.find((p) => p.id === viewId)?.persistent}
		<IconButton icon={CloseIcon} label="Close" onclick={() => removePage(viewId)} />
	{/if}
{/snippet}

<!-- On a floating group only: docks its tabs at the end of the layout (see dock.ts). -->
{#snippet dockButton(activeViewId: Id)}
	{@const group = floatingGroupOf(config, activeViewId)}
	{#if group}
		<IconButton
			icon={DockIcon}
			label="Dock in the layout"
			onclick={(event) => {
				const layoutElement = (event.currentTarget as Element).closest('.horizon-layout');
				const title = views.get(activeViewId)?.title;
				dockAtEnd(config, group);
				if (layoutElement && title !== undefined) void focusTabListOf(layoutElement, title);
			}}
		/>
	{/if}
{/snippet}

{#snippet maximizeButton(activeViewId: Id)}
	<IconButton
		icon={MaximizeIcon}
		label="Maximize"
		onclick={() => void maximizeView(activeViewId)}
	/>
{/snippet}

<svelte:head>
	<title>horizon-layout</title>
</svelte:head>

<!-- The theme is set on the body, which popout windows copy, so they show it too. -->
<svelte:body
	{@attach (body) => {
		const themeClass = themeClassMap[mainTheme]!;
		body.classList.add(themeClass);
		return () => body.classList.remove(themeClass);
	}}
/>

<div class="app">
	<aside class="sidebar">
		<div class="sidebar__column">
			<header class="sidebar__brand">
				<h1>horizon-layout</h1>
				<a href="https://github.com/play-horizon/horizon-layout">GitHub</a>
			</header>

			<section class="sidebar__section">
				<h2>Theme</h2>
				<select
					class="select"
					aria-label="Theme"
					value={mainTheme}
					onchange={(e) => (mainTheme = (e.currentTarget as HTMLSelectElement).value)}
				>
					{#each themes as theme (theme.id)}
						<option value={theme.id}>{theme.name}</option>
					{/each}
				</select>
			</section>

			<section class="sidebar__section">
				<h2>Persistence</h2>
				<label class="check">
					<input
						type="checkbox"
						checked={persistLayout}
						onchange={(e) => setPersist((e.currentTarget as HTMLInputElement).checked)}
					/>
					Save to localStorage
				</label>
			</section>
		</div>

		<div class="sidebar__column">
			<section class="sidebar__section">
				<h2>Pages</h2>
				<ul class="page-list">
					{#each pages as page (page.id)}
						<li>
							<span class="page-list__title">{page.title}</span>
							{#if !page.persistent}
								<IconButton
									icon={CloseIcon}
									label="Remove {page.title}"
									onclick={() => removePage(page.id)}
								/>
							{/if}
						</li>
					{/each}
				</ul>
				<button class="btn btn--full" onclick={addPage}>Add page</button>
				<button class="btn btn--full" onclick={resetLayout}>Reset layout</button>
			</section>

			<LayoutOptions
				bind:config
				bind:showSplitRatio
				bind:disableResizeSplits
				bind:disableDragAndDrop
				bind:hideTabBar
				bind:skipValidation
				bind:minWidthRatio
				bind:minHeightRatio
				bind:maxDepth
				bind:ratioFormat
			/>
		</div>

		<div class="sidebar__column">
			<section class="sidebar__section">
				<h2>Keyboard controls</h2>
				<KeyboardControlsEditor bindings={kbBindings} onChanged={onBindingChanged} />
				<button class="btn btn--full" onclick={resetBindings}>Reset to defaults</button>
			</section>
		</div>
	</aside>

	<main class="layout">
		<HorizonLayout
			bind:this={horizonLayout}
			bind:config
			{views}
			{translations}
			{showSplitRatio}
			{disableResizeSplits}
			{disableDragAndDrop}
			{hideTabBar}
			{skipValidation}
			{minWidthRatio}
			{minHeightRatio}
			{maxDepth}
			{formatRatio}
			{formatRatioForAria}
			{keyboardControls}
			tabgroupControls={[dockButton, maximizeButton]}
			{onPopoutClose}
			onTabDragOut={popOut}
			{onPopoutBlocked}
		/>
		<!-- Always on the page: some screen readers announce only what changes inside a status. -->
		<div class="blocked-popouts" role="status">
			{#each blockedPopouts as id (id)}
				<p>The browser blocked the {views.get(id)?.title ?? id} window.</p>
			{/each}
		</div>
		{#if config.maximizedView}
			<button
				class="btn restore"
				bind:this={restoreLayoutButton}
				onclick={() => void restoreMaximizedView()}
			>
				Restore layout
			</button>
		{/if}
	</main>
</div>

<style>
	:global(body) {
		margin: 0;
		padding: 0;
		font-family: system-ui, sans-serif;
	}

	/* Fluid root font-size: everything sized in rem scales down as the
	   viewport shrinks (vmin so portrait/landscape behave the same),
	   but never gets smaller than 11px or larger than 16px. */
	:global(html) {
		font-size: clamp(0.6875rem, 0.6rem + 0.625vmin, 1rem);
	}

	.app {
		display: flex;
		width: 100vw;
		height: 100vh;
		background: var(--hl-background);
		color: var(--hl-foreground);
	}

	.sidebar {
		width: 270px;
		flex-shrink: 0;
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding: 1rem;
		box-sizing: border-box;
		border-right: 1px solid var(--hl-border);
		background: var(--hl-card);
		overflow-y: auto;
	}

	.sidebar__column {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	/* Portrait: the sidebar becomes a horizontal panel on top of the layout
	   instead of a vertical sidebar. Declared after the base rule so the
	   overrides win. */
	@media (orientation: portrait) {
		.app {
			flex-direction: column;
		}

		/* Three fixed columns. The panel itself is capped at a fraction of
		   the viewport height and scrolls, so it never eats the layout. */
		.sidebar {
			width: auto;
			flex-direction: row;
			align-items: stretch;
			flex-wrap: wrap;
			gap: 1.25rem;
			height: 30vh;
			max-height: 30vh;
			padding: 0.75rem 1rem;
			border-right: none;
			border-bottom: 1px solid var(--hl-border);
			overflow: auto;
		}

		.sidebar__column {
			flex: 1 1 0;
			min-width: 11rem;
			min-height: 0;
			overflow-y: auto;
			scrollbar-width: thin;
		}

		.sidebar__column + .sidebar__column {
			border-left: 1px solid var(--hl-border);
			padding-left: 1.25rem;
		}

		.sidebar :global(.kbd-list) {
			columns: 2;
			column-gap: 0.75rem;
		}

		.sidebar :global(.kbd-row) {
			break-inside: avoid;
		}
	}

	.sidebar__brand {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.sidebar__brand h1 {
		margin: 0;
		font-size: 0.95rem;
		font-weight: 600;
	}

	.sidebar__brand a {
		font-size: 0.75rem;
		color: var(--hl-muted-foreground);
	}

	.sidebar__brand a:hover {
		color: var(--hl-foreground);
	}

	.sidebar h2 {
		margin: 0 0 0.25rem;
		font-size: 0.75rem;
		font-weight: 600;
	}

	.sidebar__section {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding-bottom: 0.9rem;
		border-bottom: 1px solid var(--hl-border);
	}

	.page-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	.page-list li {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 1.6rem;
		font-size: 0.75rem;
	}

	.page-list__title {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.btn {
		border: 1px solid var(--hl-border);
		background: var(--hl-secondary);
		color: var(--hl-foreground);
		font: inherit;
		font-size: 0.75rem;
		padding: 0.3rem 0.6rem;
		border-radius: var(--hl-radius);
		cursor: pointer;
	}

	.btn:hover {
		background: var(--hl-accent);
	}

	.btn--full {
		width: 100%;
	}

	.select {
		font: inherit;
		font-size: 0.75rem;
		padding: 0.25rem 0.45rem;
		border-radius: var(--hl-radius);
		border: 1px solid var(--hl-border);
		background: var(--hl-card);
		color: var(--hl-foreground);
	}

	.check {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.75rem;
	}

	.layout {
		position: relative;
		flex: 1;
		min-width: 0;
		min-height: 0;
	}

	.restore {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		z-index: 10;
		background: var(--hl-popover);
		box-shadow: var(--hl-floating-shadow);
	}

	.blocked-popouts {
		position: absolute;
		bottom: 0.5rem;
		left: 0.5rem;
		z-index: 10;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.25rem;
	}

	.blocked-popouts p {
		margin: 0;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--hl-border);
		border-radius: var(--hl-radius);
		background: var(--hl-popover);
		color: var(--demo-warning);
		box-shadow: var(--hl-floating-shadow);
		font-size: 0.75rem;
	}
</style>
