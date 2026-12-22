/**
 * Component tests of a layout in a right-to-left part of a page, rendered in jsdom through
 * `LayoutHarness` (src/test) under an element with `dir="rtl"`: the panes of a horizontal split
 * and the tabs of a group follow each other from right to left there, and the pointer, the arrow
 * keys and the drops go the way they are seen to go. jsdom has no layout, so boxes are given by
 * hand.
 * @module
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDataTransfer } from '../test/drag.ts';
import LayoutHarness from '../test/LayoutHarness.svelte';
import { release, stubPointerCapture } from '../test/pointer-capture.ts';
import type { LayoutConfig, SplitConfig, SplitDirection, TabGroupConfig } from './types.ts';

stubPointerCapture();

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** Renders a layout under an element whose direction is `dir`, and returns its config's state. */
function renderLayout(initial: LayoutConfig, dir: 'ltr' | 'rtl' = 'rtl') {
	const state = $state({ config: initial });
	const target = document.createElement('div');
	target.dir = dir;
	document.body.append(target);
	render(LayoutHarness, {
		target,
		props: {
			get config() {
				return state.config;
			},
			set config(value) {
				state.config = value;
			},
			ids: ['a', 'b', 'c', 'd'],
			showSplitRatio: true
		}
	});
	return state;
}

/** Two panes along `direction`: the first with the tabs a and b, a active, the second with c. */
function twoPanes(direction: SplitDirection = 'horizontal'): LayoutConfig {
	return {
		root: {
			direction,
			views: [
				{ tabs: ['a', 'b'], activeTabIndex: 0 },
				{ tabs: ['c'], activeTabIndex: 0 }
			],
			splitPoints: [0.5]
		}
	};
}

/** `twoPanes`, with the tab d alone in a floating group. */
function twoPanesAndAFloatingGroup(): LayoutConfig {
	return {
		...twoPanes(),
		floating: [{ tabs: ['d'], activeTabIndex: 0, rect: { x: 100, y: 0, width: 300, height: 200 } }]
	};
}

function rootOf(state: { config: LayoutConfig }): SplitConfig {
	return state.config.root as SplitConfig;
}

/** The tabs of each pane of the root split, whose panes are all tab groups. */
function tabsByPane(state: { config: LayoutConfig }): string[][] {
	return rootOf(state).views.map((view) => [...(view as TabGroupConfig).tabs]);
}

/** Presses `key` (with `modifiers`) on the tab list at `index`, the floating groups' last. */
async function pressOnTabList(index: number, key: string, modifiers: KeyboardEventInit = {}) {
	await fireEvent.keyDown(screen.getAllByRole('tablist')[index]!, { key, ...modifiers });
	await tick();
}

describe('right-to-left split handles', () => {
	/** Gives the root split a box 1000 px wide and 800 px high, its left edge at 200 px. */
	function placeSplit() {
		const split = document.querySelector('.horizon-layout-split')!;
		split.getBoundingClientRect = () => new DOMRect(200, 0, 1000, 800);
	}

	it('follow the pointer, measured from the right edge', async () => {
		const state = renderLayout(twoPanes());
		placeSplit();
		const handle = screen.getByRole('separator');

		// The split goes from 1200 px, where it starts, to 200 px: 900 px is 300 px into it.
		await fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 700 });
		await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 900 });
		expect(rootOf(state).splitPoints).toEqual([0.3]);
		await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400 });
		expect(rootOf(state).splitPoints).toEqual([0.8]);
		await release(handle, 1);
	});

	it('show the ratio on the split point', async () => {
		renderLayout(twoPanes());
		placeSplit();
		const handle = screen.getByRole('separator');

		// 30 % from the right edge is 70 % from the left one, which the label is placed from.
		await fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 700 });
		await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 900 });
		expect(screen.getByText('30.00%').style.left).toBe('70%');
		await release(handle, 1);
	});

	it('show the ratio where the handle is after the direction of the page changed', async () => {
		renderLayout(twoPanes(), 'ltr');
		const handle = screen.getByRole('separator');
		await fireEvent.keyDown(handle, { key: 'Home' });
		expect(screen.getByText('10.00%').style.left).toBe('10%');

		handle.closest<HTMLElement>('[dir]')!.dir = 'rtl';
		await fireEvent.focus(handle);
		expect(screen.getByText('10.00%').style.left).toBe('90%');

		// Without the focus moving, read at the next key: 20 % from the left edge.
		handle.closest<HTMLElement>('[dir]')!.dir = 'ltr';
		await fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
		expect(screen.getByText('20.00%').style.left).toBe('20%');
	});

	it('still follow the pointer from the top between stacked panes', async () => {
		const state = renderLayout(twoPanes('vertical'));
		placeSplit();
		const handle = screen.getByRole('separator');

		await fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientY: 400 });
		await fireEvent.pointerMove(handle, { pointerId: 1, clientY: 240 });
		expect(rootOf(state).splitPoints).toEqual([0.3]);
		await release(handle, 1);
	});

	it('go left with the left arrow and right with the right one, by every step', async () => {
		const state = renderLayout(twoPanes());
		const handle = screen.getByRole('separator');

		await fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(rootOf(state).splitPoints).toEqual([0.51]);
		await fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
		expect(rootOf(state).splitPoints).toEqual([0.41]);
		await fireEvent.keyDown(handle, { key: 'ArrowLeft', ctrlKey: true });
		expect(rootOf(state).splitPoints).toEqual([0.411]);
		await fireEvent.keyDown(handle, { key: 'ArrowRight', altKey: true });
		expect(rootOf(state).splitPoints).toEqual([0.4109]);
	});

	it('keep the up and down arrows, Home and End counting from the first pane', async () => {
		const state = renderLayout(twoPanes());
		const handle = screen.getByRole('separator');

		await fireEvent.keyDown(handle, { key: 'ArrowDown' });
		expect(rootOf(state).splitPoints).toEqual([0.51]);
		await fireEvent.keyDown(handle, { key: 'ArrowUp' });
		expect(rootOf(state).splitPoints).toEqual([0.5]);
		await fireEvent.keyDown(handle, { key: 'Home' });
		expect(rootOf(state).splitPoints).toEqual([0.1]);
		await fireEvent.keyDown(handle, { key: 'End' });
		expect(rootOf(state).splitPoints).toEqual([0.9]);
	});

	it('keep every arrow counting from the top between stacked panes', async () => {
		const state = renderLayout(twoPanes('vertical'));
		const handle = screen.getByRole('separator');

		await fireEvent.keyDown(handle, { key: 'ArrowDown' });
		expect(rootOf(state).splitPoints).toEqual([0.51]);
		await fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(rootOf(state).splitPoints).toEqual([0.52]);
	});

	it('go by the layout’s own direction: left to right within a right-to-left page', async () => {
		document.documentElement.dir = 'rtl';
		try {
			const state = renderLayout(twoPanes(), 'ltr');
			placeSplit();
			const handle = screen.getByRole('separator');

			await fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 700 });
			await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 900 });
			expect(rootOf(state).splitPoints).toEqual([0.7]);
			await release(handle, 1);
			await fireEvent.keyDown(handle, { key: 'ArrowRight' });
			expect(rootOf(state).splitPoints).toEqual([0.71]);
		} finally {
			document.documentElement.removeAttribute('dir');
		}
	});
});

describe('right-to-left tab groups', () => {
	const threeTabs = (): LayoutConfig => ({ root: { tabs: ['a', 'b', 'c'], activeTabIndex: 1 } });

	it('select the tab on the side of the arrow, the next one being on the left', async () => {
		const state = renderLayout(threeTabs());
		const activeTab = () => (state.config.root as TabGroupConfig).activeTabIndex;

		await pressOnTabList(0, 'ArrowLeft');
		expect(activeTab()).toBe(2);
		await pressOnTabList(0, 'ArrowRight');
		expect(activeTab()).toBe(1);
		await pressOnTabList(0, 'ArrowDown');
		expect(activeTab()).toBe(2);
		await pressOnTabList(0, 'ArrowUp');
		expect(activeTab()).toBe(1);
	});

	it('move the active tab to the side of the arrow with Shift', async () => {
		const state = renderLayout(threeTabs());

		await pressOnTabList(0, 'ArrowLeft', { shiftKey: true });
		expect(state.config.root).toEqual({ tabs: ['a', 'c', 'b'], activeTabIndex: 2 });
		await pressOnTabList(0, 'ArrowRight', { shiftKey: true });
		expect(state.config.root).toEqual({ tabs: ['a', 'b', 'c'], activeTabIndex: 1 });
	});

	it('move the active tab to the group on the side of the arrow with Ctrl', async () => {
		const state = renderLayout(twoPanes());

		// The first pane is the rightmost one.
		await pressOnTabList(0, 'ArrowRight', { ctrlKey: true });
		expect(tabsByPane(state)).toEqual([['a', 'b'], ['c']]);
		await pressOnTabList(0, 'ArrowLeft', { ctrlKey: true });
		expect(tabsByPane(state)).toEqual([['b'], ['c', 'a']]);
	});

	it('move a tab into the nearest pane of a nested split on that side', async () => {
		// Seen from left to right: c, b, a.
		const state = renderLayout({
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{
						direction: 'vertical',
						views: [
							{
								direction: 'horizontal',
								views: [
									{ tabs: ['b'], activeTabIndex: 0 },
									{ tabs: ['c'], activeTabIndex: 0 }
								],
								splitPoints: [0.5]
							},
							{ tabs: ['d'], activeTabIndex: 0 }
						],
						splitPoints: [0.5]
					}
				],
				splitPoints: [0.5]
			}
		});

		await pressOnTabList(0, 'ArrowLeft', { ctrlKey: true });
		expect(state.config.root).toEqual({
			direction: 'vertical',
			views: [
				{
					direction: 'horizontal',
					views: [
						{ tabs: ['b', 'a'], activeTabIndex: 1 },
						{ tabs: ['c'], activeTabIndex: 0 }
					],
					splitPoints: [0.5]
				},
				{ tabs: ['d'], activeTabIndex: 0 }
			],
			splitPoints: [0.5]
		});
	});

	it('split the active tab out on the side of the arrow with Alt', async () => {
		const state = renderLayout(twoPanes());

		// Left of the first pane: between it and the second.
		await pressOnTabList(0, 'ArrowLeft', { altKey: true });
		expect(tabsByPane(state)).toEqual([['b'], ['a'], ['c']]);
		expect(rootOf(state).splitPoints).toEqual([0.25, 0.5]);
	});

	it('split the active tab out into a new split on the side of the arrow', async () => {
		const state = renderLayout(threeTabs());

		await pressOnTabList(0, 'ArrowRight', { altKey: true });
		expect(state.config.root).toEqual({
			direction: 'horizontal',
			views: [
				{ tabs: ['b'], activeTabIndex: 0 },
				{ tabs: ['a', 'c'], activeTabIndex: 1 }
			],
			splitPoints: [0.5]
		});
	});

	it('dock a floating tab on the side of the arrow', async () => {
		const moved = renderLayout(twoPanesAndAFloatingGroup());
		await pressOnTabList(2, 'ArrowRight', { ctrlKey: true });
		expect(tabsByPane(moved)).toEqual([['a', 'b', 'd'], ['c']]);
		document.body.replaceChildren();

		const split = renderLayout(twoPanesAndAFloatingGroup());
		await pressOnTabList(2, 'ArrowLeft', { altKey: true });
		expect(tabsByPane(split)).toEqual([['a', 'b'], ['c'], ['d']]);
	});

	it('scroll their strip to the title of an active tab wider than it, at its right edge', async () => {
		renderLayout(threeTabs());
		// The strip goes from 0 to 100 px, and the tab c, 160 px wide, from -150 to 10 px.
		vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
			this: Element
		) {
			if (this.classList.contains('horizon-layout-tabgroup__tabs'))
				return new DOMRect(0, 0, 100, 32);
			if (this.querySelector(':scope > [role="tab"]')?.textContent === 'Title of c')
				return new DOMRect(-150, 0, 160, 32);
			return new DOMRect();
		});

		await pressOnTabList(0, 'End');
		// Its right edge, at 10 px, comes to the strip's, at 100 px.
		expect(screen.getByRole('tablist').parentElement!.scrollLeft).toBe(-90);
	});
});

describe('right-to-left drops', () => {
	/** Drags the tab `id` onto the `side` of the tab group showing the tab `target`. */
	async function dropOnSide(id: string, target: string, side: string) {
		const tab = screen.getByRole('tab', { name: `Title of ${id}` });
		await fireEvent.dragStart(tab, { dataTransfer: fakeDataTransfer() });
		await new Promise((resolve) => requestAnimationFrame(resolve));
		await tick();
		const group = screen.getByRole('tab', { name: `Title of ${target}` }).closest('section')!;
		const zone = group.querySelector(`.horizon-layout-tabgroup__drop-zone--${side}`)!;
		await fireEvent.dragOver(zone, { dataTransfer: fakeDataTransfer() });
		expect(group.querySelector(`.horizon-layout-tabgroup__drop-hint--${side}`)).not.toBeNull();
		await fireEvent.drop(zone, { dataTransfer: fakeDataTransfer() });
		await tick();
	}

	it('put the tab on the side of the pane it is dropped on, within its split', async () => {
		const state = renderLayout(twoPanes());

		await dropOnSide('a', 'c', 'left');
		expect(tabsByPane(state)).toEqual([['b'], ['c'], ['a']]);
		expect(rootOf(state).splitPoints).toEqual([0.5, 0.75]);
	});

	it('put the tab on that side in a new split', async () => {
		const state = renderLayout({ root: { tabs: ['a', 'b'], activeTabIndex: 0 } });

		await dropOnSide('a', 'b', 'right');
		expect(tabsByPane(state)).toEqual([['a'], ['b']]);
	});

	it('still put the tab above or below the pane', async () => {
		const state = renderLayout({ root: { tabs: ['a', 'b'], activeTabIndex: 0 } });

		await dropOnSide('a', 'b', 'top');
		expect(rootOf(state).direction).toBe('vertical');
		expect(tabsByPane(state)).toEqual([['a'], ['b']]);
	});
});
