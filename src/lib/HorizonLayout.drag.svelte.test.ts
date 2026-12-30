/**
 * Component tests of dragging tabs in HorizonLayout, rendered in jsdom through `LayoutHarness`
 * (src/test) with synthetic drag events: dropping a tab on a tab bar or on a side of a group,
 * cancelling, letting it go outside the window, and the layout changing outside in the middle of a drag.
 * @module
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDataTransfer } from '../test/drag.ts';
import LayoutHarness from '../test/LayoutHarness.svelte';
import type { Id, LayoutConfig, SplitConfig } from './types.ts';

function twoPanes(): LayoutConfig {
	return {
		root: {
			direction: 'horizontal',
			views: [
				{ tabs: ['a', 'b'], activeTabIndex: 1 },
				{ tabs: ['c'], activeTabIndex: 0 }
			],
			splitPoints: [0.5]
		}
	};
}

/** Renders the harness with a config and view ids held in `$state`, and returns them. */
function renderLayout(initial: LayoutConfig, onTabDragOut?: (id: Id, event: DragEvent) => void) {
	const state = $state({ config: initial, ids: ['a', 'b', 'c', 'd'], minWidthRatio: 0.1 });
	const { container } = render(LayoutHarness, {
		props: {
			get config() {
				return state.config;
			},
			set config(value) {
				state.config = value;
			},
			get ids() {
				return state.ids;
			},
			get minWidthRatio() {
				return state.minWidthRatio;
			},
			onTabDragOut
		}
	});
	return { state, container };
}

/** What a drag event carries; jsdom has no DataTransfer. */
function dataTransfer() {
	return { dataTransfer: fakeDataTransfer() };
}

function nextFrame() {
	return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

function tab(title: string) {
	return screen.getByRole('tab', { name: title });
}

/** Starts dragging the tab titled `title`, and waits for the frame that takes it out. */
async function startDrag(title: string) {
	const element = tab(title);
	await fireEvent.dragStart(element, dataTransfer());
	await nextFrame();
	flushSync();
	return element;
}

/** The end of a drag at a point: a mouse event, since jsdom has no `DragEvent` to carry one. */
function dragEnd(at: MouseEventInit) {
	return new MouseEvent('dragend', { bubbles: true, ...at });
}

/** The tab groups (`<section>`), in document order. */
function groups(container: HTMLElement) {
	return [...container.querySelectorAll<HTMLElement>('section.horizon-layout-tabgroup')];
}

async function dropOn(zone: Element) {
	await fireEvent.dragOver(zone, dataTransfer());
	await fireEvent.drop(zone, dataTransfer());
}

afterEach(() => vi.restoreAllMocks());

describe('dragging a tab', () => {
	it('carries the view id as its data, which Firefox needs to start the drag', async () => {
		renderLayout(twoPanes());
		const transfer = fakeDataTransfer();
		await fireEvent.dragStart(tab('Title of b'), { dataTransfer: transfer });
		expect(transfer.data.get('application/x-horizon-layout-tab')).toBe('b');
	});

	it('takes it out of its group without changing the bound config until the drop', async () => {
		const { state, container } = renderLayout(twoPanes());
		await startDrag('Title of b');

		expect(screen.queryByRole('tab', { name: 'Title of b' })).toBeNull();
		expect(screen.getByText('Body of a')).toBeTruthy();
		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeTruthy();
		expect(state.config).toEqual(twoPanes());
	});

	it('drops it at the end of another tab bar', async () => {
		const { state, container } = renderLayout(twoPanes());
		const source = await startDrag('Title of b');

		await dropOn(
			groups(container)[1]!.querySelector('.horizon-layout-tabgroup__tab-drop-zone--end')!
		);
		await fireEvent.dragEnd(source);

		expect(state.config.root).toEqual({
			direction: 'horizontal',
			views: [
				{ tabs: ['a'], activeTabIndex: 0 },
				{ tabs: ['c', 'b'], activeTabIndex: 1 }
			],
			splitPoints: [0.5]
		});
		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeNull();
	});

	it('drops it as a new pane on a side of a group, halving that group', async () => {
		const { state, container } = renderLayout(twoPanes());
		await startDrag('Title of a');

		await dropOn(
			groups(container)[1]!.querySelector('.horizon-layout-tabgroup__drop-zone--right')!
		);

		expect(state.config.root).toEqual({
			direction: 'horizontal',
			views: [
				{ tabs: ['b'], activeTabIndex: 0 },
				{ tabs: ['c'], activeTabIndex: 0 },
				{ tabs: ['a'], activeTabIndex: 0 }
			],
			splitPoints: [0.5, 0.75]
		});
	});

	it('removes the group its only tab leaves, and the split left with one pane', async () => {
		const { state, container } = renderLayout(twoPanes());
		await startDrag('Title of c');
		expect(groups(container)).toHaveLength(1);

		await dropOn(
			groups(container)[0]!.querySelector('.horizon-layout-tabgroup__tab-drop-zone--0')!
		);

		expect(state.config.root).toEqual({ tabs: ['c', 'a', 'b'], activeTabIndex: 0 });
	});

	it('puts it back where it was when the drag is cancelled', async () => {
		const { state, container } = renderLayout(twoPanes());
		const source = await startDrag('Title of b');

		await fireEvent.dragEnd(source);

		expect(state.config).toEqual(twoPanes());
		expect(within(groups(container)[0]!).getByRole('tab', { name: 'Title of b' })).toBeTruthy();
		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeNull();
	});

	it('puts it back, then tells that it was let go outside the window', async () => {
		let tabThen: HTMLElement | null = null;
		const onTabDragOut = vi.fn(() => {
			tabThen = screen.queryByRole('tab', { name: 'Title of b' });
		});
		const { state } = renderLayout(twoPanes(), onTabDragOut);
		const source = await startDrag('Title of b');

		// jsdom's window is 1024 × 768 px.
		const end = dragEnd({ clientX: 1024, clientY: 10 });
		await fireEvent(source, end);
		await tick();

		expect(onTabDragOut).toHaveBeenCalledExactlyOnceWith('b', end);
		expect(tabThen).not.toBeNull();
		expect(state.config).toEqual(twoPanes());
	});

	it('tells nothing of a drag cancelled in the window', async () => {
		const onTabDragOut = vi.fn();
		renderLayout(twoPanes(), onTabDragOut);

		await fireEvent(await startDrag('Title of b'), dragEnd({ clientX: 1023, clientY: 767 }));
		await tick();

		expect(onTabDragOut).not.toHaveBeenCalled();
	});

	it('tells nothing of a tab dropped on the layout', async () => {
		const onTabDragOut = vi.fn();
		const { container } = renderLayout(twoPanes(), onTabDragOut);
		const source = await startDrag('Title of b');

		await dropOn(
			groups(container)[1]!.querySelector('.horizon-layout-tabgroup__tab-drop-zone--end')!
		);
		await fireEvent(source, dragEnd({ clientX: 10, clientY: 10 }));
		await tick();

		expect(onTabDragOut).not.toHaveBeenCalled();
	});

	it('tells a tab let go outside, though the drop zone it left heard nothing of it', async () => {
		const onTabDragOut = vi.fn();
		const { state, container } = renderLayout(twoPanes(), onTabDragOut);
		const source = await startDrag('Title of b');

		await fireEvent.dragOver(
			groups(container)[1]!.querySelector('.horizon-layout-tabgroup__tab-drop-zone--end')!,
			dataTransfer()
		);
		await fireEvent(source, dragEnd({ clientX: 1024, clientY: 10 }));
		await tick();

		expect(state.config).toEqual(twoPanes());
		expect(onTabDragOut).toHaveBeenCalledExactlyOnceWith('b', expect.any(Event));
	});

	it('leaves no listener of a drag on the window once it ended', async () => {
		renderLayout(twoPanes());
		const added = vi.spyOn(window, 'addEventListener');
		const removed = vi.spyOn(window, 'removeEventListener');
		await fireEvent.dragEnd(await startDrag('Title of b'));

		const ofDrag = ({ mock }: typeof added | typeof removed) =>
			mock.calls.filter(([type]) => /^(drag|drop)/.test(type)).map(([type]) => type);
		expect(ofDrag(added)).toHaveLength(6);
		expect(ofDrag(removed).sort()).toEqual(ofDrag(added).sort());
	});

	it("goes by the size of the tab's own window, in a view popped out", async () => {
		const onTabDragOut = vi.fn();
		const { container } = renderLayout(twoPanes(), onTabDragOut);
		const frame = document.body.appendChild(document.createElement('iframe'));
		Object.assign(frame.contentWindow!, { innerWidth: 1600, innerHeight: 900 });
		frame.contentDocument!.body.append(container);
		// The layout is in the frame, where the queries of `screen` don't look.
		const start = async () => {
			const source = within(container).getByRole('tab', { name: 'Title of b' });
			await fireEvent.dragStart(source, { dataTransfer: fakeDataTransfer() });
			await nextFrame();
			return source;
		};

		await fireEvent(await start(), dragEnd({ clientX: 1200, clientY: 10 }));
		await tick();
		expect(onTabDragOut).not.toHaveBeenCalled();

		await fireEvent(await start(), dragEnd({ clientX: 1600, clientY: 10 }));
		await tick();
		expect(onTabDragOut).toHaveBeenCalledOnce();
		frame.remove();
	});

	it('takes a drop in a view popped out', async () => {
		const { state, container } = renderLayout(twoPanes());
		const frame = document.body.appendChild(document.createElement('iframe'));
		frame.contentDocument!.body.append(container);
		// The layout is in the frame, where the queries of `screen` don't look.
		const source = within(container).getByRole('tab', { name: 'Title of b' });
		await fireEvent.dragStart(source, { dataTransfer: fakeDataTransfer() });
		await nextFrame();
		flushSync();
		const zone = groups(container)[1]!.querySelector(
			'.horizon-layout-tabgroup__tab-drop-zone--end'
		)!;
		await fireEvent.dragOver(zone, dataTransfer());
		await fireEvent.drop(zone, dataTransfer());
		await fireEvent.dragEnd(source);
		await tick();

		expect((state.config.root as SplitConfig).views[1]).toEqual({
			tabs: ['c', 'b'],
			activeTabIndex: 1
		});
		frame.remove();
	});

	it('leaves the tab in place when the drag ends before its first frame', async () => {
		const { state, container } = renderLayout(twoPanes());
		const source = tab('Title of b');

		await fireEvent.dragStart(source, dataTransfer());
		await fireEvent.dragEnd(source);
		await nextFrame();
		flushSync();

		expect(state.config).toEqual(twoPanes());
		expect(tab('Title of b')).toBeTruthy();
		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeNull();
	});

	it('is cancelled when a tighter minimum makes the config invalid', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { state, container } = renderLayout(twoPanes());
		await startDrag('Title of b');

		// Two panes can't each be 60% wide.
		state.minWidthRatio = 0.6;
		flushSync();
		expect(screen.queryByRole('tablist')).toBeNull();
		await fireEvent.dragEnd(window);

		state.minWidthRatio = 0.1;
		flushSync();
		expect(state.config).toEqual(twoPanes());
		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeNull();
	});

	it('goes on when a view is added to the views map', async () => {
		const { state, container } = renderLayout(twoPanes());
		await startDrag('Title of b');

		state.ids = [...state.ids, 'e'];
		flushSync();
		const ends = container.querySelectorAll('.horizon-layout-tabgroup__tab-drop-zone--end');
		await dropOn(ends[1]!);
		await fireEvent.dragEnd(window);

		expect((state.config.root as SplitConfig).views).toEqual([
			{ tabs: ['a'], activeTabIndex: 0 },
			{ tabs: ['c', 'b'], activeTabIndex: 1 }
		]);
	});

	it('is cancelled by a change of the config outside, which a later drop leaves alone', async () => {
		const { state, container } = renderLayout(twoPanes());
		await startDrag('Title of b');

		const next: LayoutConfig = { root: { tabs: ['a', 'b', 'c'], activeTabIndex: 0 } };
		state.config = next;
		flushSync();
		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeNull();

		await fireEvent.drop(window, dataTransfer());
		expect(state.config).toEqual({ root: { tabs: ['a', 'b', 'c'], activeTabIndex: 0 } });
	});

	it('puts it back when the drag is cancelled over a drop zone, with no dragleave', async () => {
		const { state, container } = renderLayout(twoPanes());
		const source = await startDrag('Title of b');
		const zone = groups(container)[1]!.querySelector('.horizon-layout-tabgroup__drop-zone--right')!;
		await fireEvent.dragOver(zone, dataTransfer());
		expect(container.querySelector('.horizon-layout-tabgroup__drop-hint--right')).not.toBeNull();

		await fireEvent.dragEnd(source);

		expect(state.config).toEqual(twoPanes());

		// Nor does the next drag show the hint of the one before.
		await startDrag('Title of b');
		expect(container.querySelector('[class*="drop-hint--right"]')).toBeNull();
	});

	it('doesn’t start when the config outside moved the tab before its first frame', async () => {
		const { state, container } = renderLayout(twoPanes());
		await fireEvent.dragStart(tab('Title of b'), dataTransfer());

		state.config = {
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['c', 'b'], activeTabIndex: 0 }
				],
				splitPoints: [0.5]
			}
		};
		flushSync();
		await nextFrame();
		flushSync();

		expect(container.querySelector('.horizon-layout-tabgroup__drop-zones')).toBeNull();
		expect(within(groups(container)[1]!).getByRole('tab', { name: 'Title of b' })).toBeTruthy();
	});
});
