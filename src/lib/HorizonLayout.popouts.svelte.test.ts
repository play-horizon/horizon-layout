/**
 * Component tests of HorizonLayout's popout windows, rendered in jsdom with `window.open`
 * stubbed: opening them, the page's styles and theme they follow (and how the default theme draws
 * their content), the contexts their view reads, closing them from the config, from the window or by
 * unmounting, and the fallback for windows the browser blocks.
 * @module
 */
import { render } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRawSnippet, flushSync } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import ContextHarness from '../test/ContextHarness.svelte';
import HorizonLayout from './HorizonLayout.svelte';
import type { Id, LayoutConfig, TabGroupConfig, View } from './types.ts';

/** A window `window.open` returns: a document of its own, closed by `close`. */
class FakePopup extends EventTarget {
	readonly document = document.implementation.createHTMLDocument('');
	closed = false;

	close() {
		this.closed = true;
	}
}

function view(id: Id): View {
	return {
		title: `Title of ${id}`,
		snippet: createRawSnippet(() => ({ render: () => `<p>Body of ${id}</p>` }))
	};
}

/** Renders HorizonLayout with views a, b and c and a config held in `$state`, and returns it. */
function renderLayout(
	initial: LayoutConfig,
	callbacks: { onPopoutClose?: (id: Id) => void; onPopoutBlocked?: (id: Id) => void } = {}
) {
	const state = $state({ config: initial });
	const views = new SvelteMap<Id, View>(['a', 'b', 'c'].map((id) => [id, view(id)]));
	const result = render(HorizonLayout, {
		props: {
			get config() {
				return state.config;
			},
			set config(value) {
				state.config = value;
			},
			views,
			translations: {
				resizePane: (pane: number) => `Resize pane ${pane}`,
				floatingPanel: (title: string) => `${title}, floating`,
				tabList: (title: string) => `Tabs, ${title} shown`
			},
			...callbacks
		}
	});
	return { state, views, unmount: result.unmount };
}

/** Has `window.open` return each of `results` in turn. */
function stubOpen(...results: (FakePopup | null)[]) {
	const open = vi.spyOn(window, 'open');
	for (const result of results) open.mockReturnValueOnce(result as Window | null);
	return open;
}

/** Lets the pending promise callbacks (the deferred popout callbacks) run. */
function settle() {
	return new Promise((resolve) => setTimeout(resolve));
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('popouts', () => {
	it('open a window per id in popouts, showing its view under its title', () => {
		const popup = new FakePopup();
		const open = stubOpen(popup);
		renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

		expect(open).toHaveBeenCalledTimes(1);
		expect(popup.document.title).toBe('Title of b');
		expect(popup.document.body.textContent).toContain('Body of b');
	});

	it.each([
		{ type: '', answer: 'load' },
		{ type: '', answer: 'error' },
		{ type: 'text/css; charset=utf-8', answer: 'load' }
	])(
		"show their view once the page's stylesheets have answered there ($answer, '$type')",
		async ({ type, answer }) => {
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.type = type;
			link.setAttribute('href', 'https://example.test/theme.css');
			document.head.append(link);
			onTestFinished(() => link.remove());
			const popup = new FakePopup();
			stubOpen(popup);
			renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

			await settle();
			expect(popup.document.body.textContent).not.toContain('Body of b');

			popup.document.querySelector('link')!.dispatchEvent(new Event(answer));
			await settle();
			expect(popup.document.body.textContent).toContain('Body of b');
		}
	);

	it.each([
		{ type: '', css: '@import url(https://example.test/theme.css);', waits: true },
		{ type: '', css: 'body { margin: 0; }', waits: false },
		{ type: 'text/tailwindcss', css: '@import "tailwindcss";', waits: false }
	])(
		'wait for what a <style> imports, and for no other one ($css)',
		async ({ type, css, waits }) => {
			const style = document.createElement('style');
			style.type = type;
			style.textContent = css;
			document.head.append(style);
			onTestFinished(() => style.remove());
			const popup = new FakePopup();
			stubOpen(popup);
			renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

			await settle();
			expect(popup.document.body.textContent.includes('Body of b')).toBe(!waits);

			const copy = [...popup.document.querySelectorAll('style')].find((s) => s.textContent === css);
			copy!.dispatchEvent(new Event('load'));
			await settle();
			expect(popup.document.body.textContent).toContain('Body of b');
		}
	);

	it('show their view after a second when a stylesheet never answers', async () => {
		vi.useFakeTimers();
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.setAttribute('href', 'https://example.test/theme.css');
		document.head.append(link);
		onTestFinished(() => link.remove());
		const popup = new FakePopup();
		stubOpen(popup);
		renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

		await vi.advanceTimersByTimeAsync(999);
		expect(popup.document.body.textContent).not.toContain('Body of b');
		await vi.advanceTimersByTimeAsync(1);
		expect(popup.document.body.textContent).toContain('Body of b');
	});

	it('give their view the contexts it has in the page, when opened on a retry', async () => {
		const popup = new FakePopup();
		const open = stubOpen(null, popup);
		render(ContextHarness, { value: 'shared' });
		await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));

		expect(popup.document.body.textContent).toContain('Context: shared');
	});

	it('show their view on a background, scrolling, with no body margin, in the default theme', () => {
		// Read from disk: vitest hands CSS imports to the tests empty. The popout copies it.
		const theme = document.createElement('style');
		theme.textContent = readFileSync(join(import.meta.dirname, 'horizon-layout.css'), 'utf8');
		document.head.append(theme);
		// A frame's window, which computes styles, as the popout window.
		const frame = document.createElement('iframe');
		document.body.append(frame);
		try {
			const popup = frame.contentWindow!;
			// The browser's default stylesheet, which jsdom doesn't apply: a margin around the body.
			const browserDefaults = popup.document.createElement('style');
			browserDefaults.textContent = 'body { margin: 8px; }';
			popup.document.head.append(browserDefaults);
			stubOpen(popup as unknown as FakePopup);
			renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });
			const content = popup.document.querySelector(
				'.horizon-layout__popout > .horizon-layout__content'
			)!;
			const style = popup.getComputedStyle(content);
			// --hl-card of the dark theme, #141a2b: the background of a docked view's content.
			expect(style.backgroundColor).toBe('rgb(20, 26, 43)');
			expect(style.overflow).toBe('auto');
			expect(popup.getComputedStyle(popup.document.body).margin).toBe('0px');
		} finally {
			frame.remove();
			theme.remove();
		}
	});

	it('follow their view when the views change', () => {
		const popup = new FakePopup();
		stubOpen(popup);
		const { views } = renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

		views.set('b', { ...view('b'), title: 'Renamed b' });
		flushSync();

		expect(popup.document.title).toBe('Renamed b');
	});

	it('follow the page styles and theme until they close', async () => {
		const popup = new FakePopup();
		stubOpen(popup);
		const { state } = renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });
		const style = document.createElement('style');
		style.textContent = '.late { color: red }';

		try {
			document.head.append(style);
			document.documentElement.classList.add('light');
			await settle();
			expect(popup.document.head.querySelector('style')?.textContent).toBe('.late { color: red }');
			expect(popup.document.documentElement.className).toBe('light');

			state.config = { root: { tabs: ['a', 'b'], activeTabIndex: 0 } };
			flushSync();
			document.documentElement.classList.remove('light');
			await settle();
			expect(popup.document.documentElement.className).toBe('light');
		} finally {
			style.remove();
			document.documentElement.removeAttribute('class');
		}
	});

	it('close their window when the config drops them, without calling onPopoutClose', () => {
		const popup = new FakePopup();
		stubOpen(popup);
		const onPopoutClose = vi.fn();
		const { state } = renderLayout(
			{ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] },
			{ onPopoutClose }
		);

		state.config = { root: { tabs: ['a'], activeTabIndex: 0 } };
		flushSync();

		expect(popup.closed).toBe(true);
		expect(onPopoutClose).not.toHaveBeenCalled();
	});

	it('close their window when the layout is unmounted, without calling onPopoutClose', () => {
		const popup = new FakePopup();
		stubOpen(popup);
		const onPopoutClose = vi.fn();
		const { unmount } = renderLayout(
			{ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] },
			{ onPopoutClose }
		);

		unmount();

		expect(popup.closed).toBe(true);
		expect(onPopoutClose).not.toHaveBeenCalled();
	});

	it('call onPopoutClose once the config no longer lists the window the user closed', async () => {
		const popup = new FakePopup();
		const open = stubOpen(popup);
		let seen: LayoutConfig | undefined;
		const { state } = renderLayout(
			{ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] },
			{
				onPopoutClose: (id) => {
					seen = $state.snapshot(state.config);
					(state.config.root as TabGroupConfig).tabs.push(id);
				}
			}
		);

		popup.dispatchEvent(new Event('pagehide'));
		await settle();
		flushSync();

		expect(seen).toEqual({ root: { tabs: ['a'], activeTabIndex: 0 } });
		expect(state.config).toEqual({ root: { tabs: ['a', 'b'], activeTabIndex: 0 } });
		expect(open).toHaveBeenCalledTimes(1);
	});

	it('stay in a window whose unload may still be cancelled, until it is hidden', async () => {
		const popup = new FakePopup();
		stubOpen(popup);
		const onPopoutClose = vi.fn();
		const { state } = renderLayout(
			{ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] },
			{ onPopoutClose }
		);

		popup.dispatchEvent(new Event('beforeunload', { cancelable: true }));
		await settle();
		expect(state.config.popouts).toEqual(['b']);
		expect(popup.document.body.childElementCount).toBeGreaterThan(0);
		expect(onPopoutClose).not.toHaveBeenCalled();

		popup.dispatchEvent(new Event('pagehide'));
		await settle();
		expect(state.config.popouts).toBeUndefined();
		expect(onPopoutClose).toHaveBeenCalledExactlyOnceWith('b');
	});

	it('close their window when the page is hidden, not when its unload may still be cancelled', () => {
		const popup = new FakePopup();
		stubOpen(popup);
		const { state } = renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

		window.dispatchEvent(new Event('beforeunload'));
		expect(popup.closed).toBe(false);

		window.dispatchEvent(new Event('pagehide'));
		expect(popup.closed).toBe(true);
		expect(state.config.popouts).toEqual(['b']);
	});

	it('open once the browser lets a blocked window open within 500 ms', () => {
		vi.useFakeTimers();
		const popup = new FakePopup();
		const open = stubOpen(null, null, popup);
		const { state } = renderLayout({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });

		vi.advanceTimersByTime(600);
		flushSync();

		expect(open).toHaveBeenCalledTimes(3);
		expect(popup.document.title).toBe('Title of b');
		expect(state.config.popouts).toEqual(['b']);
	});

	it('move a window still blocked after 500 ms into the last tab group', () => {
		vi.useFakeTimers();
		vi.spyOn(window, 'open').mockReturnValue(null);
		const { state } = renderLayout({
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['c'], activeTabIndex: 0 }
				],
				splitPoints: [0.5]
			},
			popouts: ['b']
		});

		vi.advanceTimersByTime(600);
		flushSync();

		expect(state.config).toEqual({
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['c', 'b'], activeTabIndex: 1 }
				],
				splitPoints: [0.5]
			}
		});
	});

	it('make a window still blocked after 500 ms the docked layout when nothing is docked', () => {
		vi.useFakeTimers();
		vi.spyOn(window, 'open').mockReturnValue(null);
		const { state } = renderLayout({ popouts: ['b'] });

		vi.advanceTimersByTime(600);
		flushSync();

		expect(state.config).toEqual({ root: { tabs: ['b'], activeTabIndex: 0 } });
	});

	it('call onPopoutBlocked once the config no longer lists a window still blocked', async () => {
		vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
		vi.spyOn(window, 'open').mockReturnValue(null);
		let seen: LayoutConfig | undefined;
		const { state } = renderLayout(
			{ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] },
			{
				onPopoutBlocked: (id) => {
					seen = $state.snapshot(state.config);
					(state.config.root as TabGroupConfig).tabs.unshift(id);
				}
			}
		);

		vi.advanceTimersByTime(600);
		await settle();
		flushSync();

		expect(seen).toEqual({ root: { tabs: ['a'], activeTabIndex: 0 } });
		expect(state.config).toEqual({ root: { tabs: ['b', 'a'], activeTabIndex: 0 } });
	});
});
