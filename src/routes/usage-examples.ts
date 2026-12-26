/**
 * The code examples the demo's pages show, as text. They are kept out of the components: Vite's
 * dependency scan reads import lines anywhere in a component's script, also inside a string, and
 * reports the ones of an example as missing packages.
 * @module
 */

/** How to float a view, for the floating panel's guide. */
export const floatingUsage = `import { findTabGroup, floatView } from 'horizon-layout';

// Bring the docs to the front if they are open, float them otherwise.
const group = findTabGroup(config, 'docs');
if (group) group.activeTabIndex = group.tabs.indexOf('docs');
else floatView(config, 'docs', { x: 80, y: 60, width: 420, height: 520 });`;

/** How to use the layout in an app. */
export const usage = `<script lang="ts">
  import { HorizonLayout } from 'horizon-layout';
  import { SvelteMap } from 'svelte/reactivity';
  import type { LayoutConfig } from 'horizon-layout';
  import 'horizon-layout/horizon-layout.css';

  const views = new SvelteMap([
    ['editor', { title: 'Editor', snippet: editorSnippet }],
    ['preview', { title: 'Preview', snippet: previewSnippet }]
  ]);

  let config = $state<LayoutConfig>({
    root: {
      direction: 'horizontal',
      views: [
        { tabs: ['editor'], activeTabIndex: 0 },
        { tabs: ['preview'], activeTabIndex: 0 }
      ],
      splitPoints: [0.5]
    }
  });
</script>

{#snippet editorSnippet()}<MyEditor />{/snippet}
{#snippet previewSnippet()}<MyPreview />{/snippet}

<HorizonLayout bind:config {views} />`;
