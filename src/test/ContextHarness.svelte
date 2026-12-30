<!-- @component
A HorizonLayout for the popout tests, under a component that sets a context: one view docked, and
one in a popout, whose body (`ContextReader`) shows what it reads of that context.
-->
<script lang="ts">
	import { setContext, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import HorizonLayout from '#lib/HorizonLayout.svelte';
	import type { Id, LayoutConfig, View } from '#lib/types.js';
	import ContextReader from './ContextReader.svelte';

	let {
		value
	}: {
		/** The value of the context. */
		value: string;
	} = $props();

	setContext(
		'value',
		untrack(() => value)
	);

	let config = $state<LayoutConfig>({
		root: { tabs: ['docked'], activeTabIndex: 0 },
		popouts: ['popout']
	});
	const views = new SvelteMap<Id, View>([
		['docked', { title: 'Docked', snippet: docked }],
		['popout', { title: 'Popout', snippet: popout }]
	]);
</script>

{#snippet docked()}
	<p>Docked</p>
{/snippet}

{#snippet popout()}
	<ContextReader />
{/snippet}

<HorizonLayout bind:config {views} />
