<!-- @component
Shows the value of the context `ContextHarness` sets, or "none" where the component can't read it.
-->
<script lang="ts">
	import { getContext } from 'svelte';

	const value = getContext<string | undefined>('value') ?? 'none';
</script>

<p>Context: {value}</p>
