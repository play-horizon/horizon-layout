import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import DemoPage from './DemoPage.svelte';
import { floatingUsage, usage } from './usage-examples.js';

describe('the code examples of the demo', () => {
	it.each([
		{ kind: 'usage', example: usage },
		{ kind: 'floating', example: floatingUsage }
	] as const)('are shown whole by the $kind page', ({ kind, example }) => {
		render(DemoPage, { kind, title: 'Example', config: () => ({}) });
		const page = screen.getByRole('region', { name: 'Example' });
		expect(page.querySelector('pre code')?.textContent).toBe(example);
	});

	it('are not in the components, where Vite would scan their imports', () => {
		const components = import.meta.glob<string>('./*.svelte', {
			query: '?raw',
			import: 'default',
			eager: true
		});
		expect(Object.keys(components)).toContain('./DemoPage.svelte');
		for (const [file, source] of Object.entries(components)) {
			// A component's own imports are indented with one tab, those of an example are not.
			expect(source.match(/^(?!\t)\s*import\b.*/gm), file).toBeNull();
		}
	});
});
