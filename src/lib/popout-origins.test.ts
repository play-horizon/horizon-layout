/**
 * Unit tests of `PopoutOrigins` (popout-origins.ts): where a view goes back to
 * when its popout window closes.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type {
	LayoutConfig,
	NodeConfig,
	SplitConfig,
	SplitDirection,
	TabGroupConfig
} from './types.ts';
import { PopoutOrigins } from './popout-origins.ts';
import { cloneConfig, findTabGroup } from './utils.ts';

const views = new Map(['a', 'b', 'c', 'd', 'e', 'f', 'h', 'x'].map((id) => [id, id]));

/** A tab group of `tabs`, showing the one at `activeTabIndex`. */
function group(tabs: TabGroupConfig['tabs'], activeTabIndex = 0): TabGroupConfig {
	return { tabs, activeTabIndex };
}

/**
 * Park and Miller's generator, so that the layouts and the orders are the same each time: gives a
 * whole number under its limit.
 */
function randomNumbers(): (limit: number) => number {
	let seed = 1;
	return (limit) => {
		seed = (seed * 48271) % 2147483647;
		return seed % limit;
	};
}

/**
 * A layout of splits in splits, the root's along `direction`, a split often in one of its own
 * direction, with the views it holds.
 */
function randomLayout(below: (limit: number) => number, direction: SplitDirection) {
	const ids: string[] = [];
	const node = (along: SplitDirection, depth: number): NodeConfig => {
		if (depth === 0 || below(3) === 0) {
			const tabs = Array.from({ length: 1 + below(3) }, (_, i) => `view ${ids.length + i}`);
			ids.push(...tabs);
			return group(tabs as TabGroupConfig['tabs'], below(tabs.length));
		}
		const other = along === 'horizontal' ? 'vertical' : 'horizontal';
		// Panes of 0.2 to 0.6, in steps of 0.05.
		const first = 0.2 + 0.05 * below(5);
		const second = first + 0.2 + 0.05 * below(5);
		const splitPoints = second > 0.8 || below(2) === 0 ? [first] : [first, second];
		return {
			direction: along,
			views: [first, ...splitPoints].map(() => node(below(3) === 0 ? along : other, depth - 1)),
			splitPoints: splitPoints.map((point) => Number(point.toFixed(4)))
		} as SplitConfig;
	};
	const whole: LayoutConfig = { root: node(direction, 3) };
	return { whole, ids };
}

/** `ids` in another order. */
function shuffled(below: (limit: number) => number, ids: readonly string[]): string[] {
	const left = [...ids];
	return ids.map(() => left.splice(below(left.length), 1)[0]!);
}

/** What `config` holds and where, without the sizes, nor which tab is in front. */
function placesOf(config: LayoutConfig): unknown {
	const placesIn = (node: NodeConfig): unknown =>
		'tabs' in node ? node.tabs : { [node.direction]: node.views.map(placesIn) };
	return { places: config.root && placesIn(config.root), popouts: config.popouts };
}

describe('PopoutOrigins', () => {
	it('puts a tab back at its index in its group, active', () => {
		const config: LayoutConfig = { root: { tabs: ['a', 'b', 'c'], activeTabIndex: 2 } };
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		expect(config).toEqual({ root: { tabs: ['a', 'c'], activeTabIndex: 1 }, popouts: ['b'] });

		origins.restore(config, 'b', views);
		expect(config).toEqual({ root: { tabs: ['a', 'b', 'c'], activeTabIndex: 1 } });
	});

	it('puts a view back in a copy, then again in the layout', () => {
		const config: LayoutConfig = { root: { tabs: ['a', 'b', 'c'], activeTabIndex: 0 } };
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		const saved = cloneConfig(config);
		origins.restore(saved, 'b', views);
		expect(saved).toEqual({ root: { tabs: ['a', 'b', 'c'], activeTabIndex: 1 } });
		expect(config).toEqual({ root: { tabs: ['a', 'c'], activeTabIndex: 0 }, popouts: ['b'] });

		origins.restore(config, 'b', views);
		expect(config).toEqual(saved);
	});

	it('puts a view back when the bound config already dropped it from popouts', () => {
		const config: LayoutConfig = { root: { tabs: ['a', 'b'], activeTabIndex: 0 } };
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		config.popouts = undefined;

		origins.restore(config, 'b', views);
		expect(config).toEqual({ root: { tabs: ['a', 'b'], activeTabIndex: 1 } });
	});

	it('gives a last pane its own pane back, after its neighbour', () => {
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['b'], activeTabIndex: 0 },
					{ tabs: ['c'], activeTabIndex: 0 }
				],
				splitPoints: [0.3, 0.6]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'c');
		expect(config).toEqual({
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['b'], activeTabIndex: 0 }
				],
				splitPoints: [0.3]
			},
			popouts: ['c']
		});

		origins.restore(config, 'c', views);
		// `b` spans 0.3 to 1; `c` was 0.4 wide beside its 0.3, so it takes 4/7 of it: from 0.6.
		expect(config).toEqual({
			root: {
				direction: 'horizontal',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['b'], activeTabIndex: 0 },
					{ tabs: ['c'], activeTabIndex: 0 }
				],
				splitPoints: [0.3, 0.6]
			}
		});
	});

	it('gives a first pane its own pane back when its split collapsed', () => {
		const config: LayoutConfig = {
			root: {
				direction: 'vertical',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['b'], activeTabIndex: 0 }
				],
				splitPoints: [0.25]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'a');
		expect(config).toEqual({ root: { tabs: ['b'], activeTabIndex: 0 }, popouts: ['a'] });

		origins.restore(config, 'a', views);
		expect(config).toEqual({
			root: {
				direction: 'vertical',
				views: [
					{ tabs: ['a'], activeTabIndex: 0 },
					{ tabs: ['b'], activeTabIndex: 0 }
				],
				splitPoints: [0.25]
			}
		});
	});

	it("takes half its neighbour's space when its own size is too small there", () => {
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [group(['a']), group(['b']), group(['c'])],
				splitPoints: [0.4, 0.8]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'c');
		config.root = {
			direction: 'horizontal',
			views: [group(['a']), group(['b'])],
			splitPoints: [0.75]
		};

		// `c` was 0.2 wide beside the 0.4 of `b`: a third of the 0.25 left is 0.0833, under 0.1.
		origins.restore(config, 'c', views);
		expect(config.root).toEqual({
			direction: 'horizontal',
			views: [group(['a']), group(['b']), group(['c'])],
			splitPoints: [0.75, 0.875]
		});
	});

	it("makes the view a tab of its neighbour's group when no pane beside it is large enough", () => {
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [group(['a']), group(['b']), group(['c'])],
				splitPoints: [0.4, 0.8]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'c');
		config.root = {
			direction: 'horizontal',
			views: [group(['a']), group(['b'])],
			splitPoints: [0.85]
		};
		const copy = cloneConfig(config);

		// Half of 0.15 is 0.075, under the default minimum of 0.1.
		origins.restore(config, 'c', views);
		expect(config.root).toEqual({
			direction: 'horizontal',
			views: [group(['a']), group(['b', 'c'], 1)],
			splitPoints: [0.85]
		});

		// 0.15 × 2/3 is 0.1: `c` starts at 0.95 with a minimum of 0.05.
		origins.restore(copy, 'c', views, { minWidthRatio: 0.05 });
		expect(copy.root).toEqual({
			direction: 'horizontal',
			views: [group(['a']), group(['b']), group(['c'])],
			splitPoints: [0.85, 0.95]
		});
	});

	it('gives a pane beside a split its place beside the whole of it', () => {
		const stacked: LayoutConfig['root'] = {
			direction: 'vertical',
			views: [group(['b']), group(['c'])],
			splitPoints: [0.6]
		};
		const whole: LayoutConfig = {
			root: { direction: 'horizontal', views: [group(['a']), stacked], splitPoints: [0.25] }
		};
		const config = cloneConfig(whole);
		const origins = new PopoutOrigins();
		origins.popOut(config, 'a');
		expect(config).toEqual({ root: stacked, popouts: ['a'] });

		origins.restore(config, 'a', views);
		expect(config).toEqual(whole);
	});

	it('gives a pane its place beside what is left of a split, and of what was added to it', () => {
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [
					{
						direction: 'vertical',
						views: [group(['b']), group(['c'])],
						splitPoints: [0.5]
					},
					group(['a'])
				],
				splitPoints: [0.6]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'a');
		const left: LayoutConfig['root'] = {
			direction: 'vertical',
			views: [group(['b']), group(['x'])],
			splitPoints: [0.5]
		};
		config.root = left;

		origins.restore(config, 'a', views);
		expect(config.root).toEqual({
			direction: 'horizontal',
			views: [left, group(['a'])],
			splitPoints: [0.6]
		});
	});

	it.each([
		[0.2, 0.5],
		[0.1, 0.5]
	])('gives a middle pane its size back, from %f to %f', (start, end) => {
		const whole: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [group(['a']), group(['b']), group(['c'])],
				splitPoints: [start, end]
			}
		};
		const config = cloneConfig(whole);
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		origins.restore(config, 'b', views);
		expect(config).toEqual(whole);
	});

	it('gives a middle pane its place beside the pane before it when the one after has no room', () => {
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [group(['a']), group(['b']), group(['c'])],
				splitPoints: [0.4, 0.6]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		config.root = {
			direction: 'horizontal',
			views: [group(['a']), group(['c'])],
			splitPoints: [0.9]
		};

		// `b` was 0.2 wide beside the 0.4 of `a`: it takes a third of its 0.9.
		origins.restore(config, 'b', views);
		expect(config.root).toEqual({
			direction: 'horizontal',
			views: [group(['a']), group(['b']), group(['c'])],
			splitPoints: [0.6, 0.9]
		});
	});

	it('puts any view of any layout back exactly where it was when nothing else changed', () => {
		const below = randomNumbers();
		for (let i = 0; i < 60; i++) {
			const { whole, ids } = randomLayout(below, i % 2 ? 'horizontal' : 'vertical');
			const all = new Map(ids.map((id) => [id, id]));
			for (const id of ids) {
				const config = cloneConfig(whole);
				const origins = new PopoutOrigins();
				origins.popOut(config, id);
				origins.restore(config, id, all);
				// It comes back in front of its tabs.
				const expected = cloneConfig(whole);
				const its = findTabGroup(expected, id)!;
				its.activeTabIndex = its.tabs.indexOf(id);
				expect(config).toEqual(expected);
			}
		}
	});

	describe('with several views popped out', () => {
		/** `a`, `b` and `c` in one group, on the left of `d`. */
		const whole = (activeTabIndex: number): LayoutConfig => ({
			root: {
				direction: 'horizontal',
				views: [group(['a', 'b', 'c'], activeTabIndex), group(['d'])],
				splitPoints: [0.3]
			}
		});

		// The active tab is the last one put back.
		it.each([
			[['a', 'b'], ['a', 'b'], 1],
			[['a', 'b'], ['b', 'a'], 0],
			[['a', 'b', 'c'], ['a', 'b', 'c'], 2],
			[['a', 'b', 'c'], ['c', 'b', 'a'], 0],
			[['c', 'a', 'b'], ['b', 'c', 'a'], 0]
		])('puts tabs of one group popped out as %j and closed as %j in it', (out, back, active) => {
			const config = whole(0);
			const origins = new PopoutOrigins();
			for (const id of out) origins.popOut(config, id);
			const saved = cloneConfig(config);
			for (const id of back) origins.restore(config, id, views);
			expect(config).toEqual(whole(active));

			// So does a copy to save, in the order `popouts` lists them.
			for (const id of out) origins.restore(saved, id, views);
			expect(saved).toEqual(whole('abc'.indexOf(out[out.length - 1]!)));
		});

		it.each([
			['c', 'd'],
			['d', 'c']
		])('puts panes beside each other again, %s closed before %s', (first, second) => {
			const panes: LayoutConfig = {
				root: {
					direction: 'horizontal',
					views: [group(['c']), group(['d'])],
					splitPoints: [0.3]
				}
			};
			const config = cloneConfig(panes);
			const origins = new PopoutOrigins();
			origins.popOut(config, 'c');
			origins.popOut(config, 'd');
			expect(config).toEqual({ popouts: ['c', 'd'] });

			origins.restore(config, first, views);
			origins.restore(config, second, views);
			expect(config).toEqual(panes);
		});
	});

	describe('with several panes of a layout of splits popped out', () => {
		/** `a`, then `b` over `c` and `d` side by side. */
		const whole: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [
					group(['a']),
					{
						direction: 'vertical',
						views: [
							group(['b']),
							{ direction: 'horizontal', views: [group(['c']), group(['d'])], splitPoints: [0.5] }
						],
						splitPoints: [0.4]
					}
				],
				splitPoints: [0.25]
			}
		};

		it('puts a pane back beside its neighbour, not in the split that took its place', () => {
			const config = cloneConfig(whole);
			const origins = new PopoutOrigins();
			origins.popOut(config, 'c');
			origins.popOut(config, 'b');
			// Only `a` and `d` are left, side by side as `c` and `d` were.
			origins.restore(config, 'c', views);
			origins.restore(config, 'b', views);
			expect(config).toEqual(whole);
		});

		it('looks further up for a neighbour when every pane beside it is gone', () => {
			const config = cloneConfig(whole);
			const origins = new PopoutOrigins();
			for (const id of ['b', 'c', 'd']) origins.popOut(config, id);
			origins.restore(config, 'b', views);
			// `b` was in the 0.75 beside the 0.25 of `a`.
			expect(config).toEqual({
				root: {
					direction: 'horizontal',
					views: [group(['a']), group(['b'])],
					splitPoints: [0.25]
				},
				popouts: ['c', 'd']
			});
		});

		it('puts every view of any layout back in its place, in whatever order they come', () => {
			const below = randomNumbers();
			// Panes of any size: with a minimum, one too small to share its space takes a tab instead.
			const anySize = { minWidthRatio: 0, minHeightRatio: 0 };
			for (let i = 0; i < 60; i++) {
				const layout = randomLayout(below, i % 2 ? 'horizontal' : 'vertical');
				const all = new Map(layout.ids.map((id) => [id, id]));
				const out = shuffled(below, layout.ids).slice(0, 1 + below(layout.ids.length));
				const config = cloneConfig(layout.whole);
				const origins = new PopoutOrigins();
				for (const id of out) origins.popOut(config, id);

				// A copy to save, in the order `popouts` lists them.
				const saved = cloneConfig(config);
				for (const id of config.popouts ?? []) origins.restore(saved, id, all, anySize);
				expect(placesOf(saved)).toEqual(placesOf(layout.whole));

				for (const id of shuffled(below, out)) origins.restore(config, id, all, anySize);
				expect(placesOf(config)).toEqual(placesOf(layout.whole));
			}
		});
	});

	it('joins its split again though a view was added to it', () => {
		const ids = ['a', 'b', 'c', 'x'];
		const all = new Map(ids.map((id) => [id, id]));
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [group(['a']), group(['b']), group(['c'])],
				splitPoints: [0.3, 0.6]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		const split = config.root as SplitConfig;
		split.views.push(group(['x']));
		split.splitPoints.push(0.8);
		// No deeper: a split of its own beside a neighbour would be refused.
		origins.restore(config, 'b', all, { maxDepth: 2 });
		expect(placesOf(config)).toEqual({ places: { horizontal: ids.map((id) => [id]) } });
	});

	it('gives a pane beside a split along the same direction its size back', () => {
		const inner: NodeConfig = {
			direction: 'horizontal',
			views: [group(['b']), group(['c'])],
			splitPoints: [0.5]
		};
		const whole: LayoutConfig = {
			root: { direction: 'horizontal', views: [group(['a']), inner], splitPoints: [0.4] }
		};
		const config = cloneConfig(whole);
		const origins = new PopoutOrigins();
		origins.popOut(config, 'a');
		expect(config).toEqual({ root: inner, popouts: ['a'] });
		origins.restore(config, 'a', views);
		expect(config).toEqual(whole);
	});

	it('floats a floating view again at the same place', () => {
		const rect = { x: 10, y: 20, width: 300, height: 200 };
		const config: LayoutConfig = {
			root: { tabs: ['a'], activeTabIndex: 0 },
			floating: [{ tabs: ['f'], activeTabIndex: 0, rect }]
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'f');
		expect(config).toEqual({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['f'] });

		origins.restore(config, 'f', views);
		expect(config).toEqual({
			root: { tabs: ['a'], activeTabIndex: 0 },
			floating: [
				{ tabs: ['f'], activeTabIndex: 0, rect: { x: 10, y: 20, width: 300, height: 200 } }
			]
		});
	});

	it('puts a tab of a floating group back in it, or floats it there once the group is gone', () => {
		const rect = { x: 10, y: 20, width: 300, height: 200 };
		const config: LayoutConfig = {
			root: group(['a']),
			floating: [{ tabs: ['f', 'h'], activeTabIndex: 1, rect }]
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'f');
		const alone = cloneConfig(config);
		alone.floating = undefined;

		origins.restore(config, 'f', views);
		expect(config.floating).toEqual([{ tabs: ['f', 'h'], activeTabIndex: 0, rect }]);
		origins.restore(alone, 'f', views);
		expect(alone.floating).toEqual([{ tabs: ['f'], activeTabIndex: 0, rect }]);
	});

	it('puts the view last in the layout when its neighbours are gone', () => {
		const config: LayoutConfig = {
			root: {
				direction: 'horizontal',
				views: [group(['a', 'b']), group(['c'])],
				splitPoints: [0.5]
			}
		};
		const origins = new PopoutOrigins();
		origins.popOut(config, 'b');
		config.root = group(['d', 'e']);

		origins.restore(config, 'b', views);
		expect(config).toEqual({ root: group(['d', 'e', 'b'], 2) });
	});

	it('docks a view it never popped out, such as a popout of a restored layout', () => {
		const config: LayoutConfig = { popouts: ['x'] };

		new PopoutOrigins().restore(config, 'x', views);
		expect(config).toEqual({ root: { tabs: ['x'], activeTabIndex: 0 } });
	});

	it('ignores a view the layout has not', () => {
		const config: LayoutConfig = { root: { tabs: ['a'], activeTabIndex: 0 } };

		new PopoutOrigins().popOut(config, 'x');
		expect(config).toEqual({ root: { tabs: ['a'], activeTabIndex: 0 } });
	});

	it('ignores a view that is already popped out', () => {
		const config: LayoutConfig = { root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] };

		new PopoutOrigins().popOut(config, 'b');
		expect(config).toEqual({ root: { tabs: ['a'], activeTabIndex: 0 }, popouts: ['b'] });
	});
});
