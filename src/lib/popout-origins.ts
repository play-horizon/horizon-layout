/**
 * Where popped-out views come from: popping a view out of the main layout into its own window, and
 * putting it back where it was when the user closes that window (`onPopoutClose`) or the
 * browser blocks it (`onPopoutBlocked`). Each view keeps the whole layout as it was when it left,
 * the views popped out before it back in their places, so it finds its place whichever of its
 * neighbours are still there: in its tab group, as a pane of its own beside the pane or the split
 * it was next to, or floating where it was.
 * @module
 */
import type {
	Id,
	LayoutConfig,
	NodeConfig,
	SplitConfig,
	SplitDirection,
	TabGroupConfig
} from './types.ts';
import {
	buildNodeParentMap,
	cloneConfig,
	findTabGroup,
	floatView,
	nodeConfigType,
	removeView,
	validateConfig,
	type ValidateConfigOptions
} from './utils.ts';
import { roundSplitPoint } from './internal-utils.ts';
import { lastTabGroup } from './layout-tree.ts';

/**
 * Where each popped-out view of one layout goes back to. Keep one for as long as the layout's config.
 *
 * @example
 * const origins = new PopoutOrigins();
 * // A button pops the view 'console' out; closing its window (`onPopoutClose`) puts it back.
 * origins.popOut(config, 'console');
 * origins.restore(config, 'console', views);
 */
export class PopoutOrigins {
	/** The layout each view was popped out of, with every view in it. */
	readonly #origins = new Map<Id, LayoutConfig>();

	/**
	 * Moves the view `id` out of `config`, in place, into `config.popouts`, and remembers where it
	 * was. Does nothing for a view that isn't in a tab group, such as one already popped out.
	 */
	popOut(config: LayoutConfig, id: Id): void {
		if (!findTabGroup(config, id)) return;
		const origin = cloneConfig(config);
		for (const other of config.popouts ?? []) {
			const otherOrigin = this.#origins.get(other);
			if (otherOrigin) putBack(origin, other, otherOrigin, () => true);
		}
		this.#origins.set(id, origin);
		removeView(config, id);
		config.popouts = [...(config.popouts ?? []), id];
	}

	/**
	 * Puts the popped-out view `id` back into `config`, in place, where `popOut` found it, as the
	 * active tab of its group. Its former neighbours lead it there: the nearest tab of its group
	 * that is still in the layout, else the nearest pane or split, beside which it gets a pane of
	 * its own. That pane has the size it had while its neighbours have theirs; otherwise it takes as
	 * large a share of the one it goes beside, or half of it when that is too small. A pane is made
	 * only when `validateConfig` accepts the result with `views` and `options`: give the
	 * `minWidthRatio`, `minHeightRatio` and `maxDepth` given to HorizonLayout. When none fits, the
	 * view becomes a tab beside its neighbour. With no neighbour left, or for a view `popOut` never
	 * took out, it becomes the last tab of the docked layout.
	 *
	 * It can be called again for the same view, so also on a copy of the config while the view is
	 * popped out, to save the layout with every view in it.
	 */
	restore<V>(
		config: LayoutConfig,
		id: Id,
		views: ReadonlyMap<Id, V>,
		options: ValidateConfigOptions = {}
	): void {
		putBack(config, id, this.#origins.get(id) ?? {}, (candidate) => {
			try {
				validateConfig(candidate, views, options);
				return true;
			} catch {
				return false;
			}
		});
	}
}

/** Where a view gets a pane of its own, told by views so that it can be found in any copy. */
interface PanePlace {
	/** The docked view nearest to the pane. */
	nearest: Id;
	/** Whether a view may be in the node the pane goes beside. */
	isBeside: (view: Id) => boolean;
	/** Whether a view may be in the split the pane joins: one of those that were in its own. */
	isWithin: (view: Id) => boolean;
	direction: SplitDirection;
	/** Whether the pane comes after that node, or before it. */
	isAfter: boolean;
	/** The share of that node's space the pane takes. */
	share: number;
}

// Puts the view `id` where it is in `origin`. HorizonLayout calls `onPopoutClose` before the bound
// config catches up, so `config.popouts` may still list the view: it is taken out here.
function putBack(
	config: LayoutConfig,
	id: Id,
	origin: LayoutConfig,
	isValid: (candidate: LayoutConfig) => boolean
): void {
	removeView(config, id);
	const group = findTabGroup(origin, id);
	if (group && putInGroup(config, id, group.tabs)) return;
	const floating = origin.floating?.find((candidate) => candidate === group);
	if (floating) {
		floatView(config, id, floating.rect);
		return;
	}
	const places = group ? panePlacesOf(config, origin, group) : [];
	for (const place of [...places, ...places.map((place) => ({ ...place, share: 0.5 }))]) {
		const candidate = cloneConfig(config);
		addPane(candidate, id, place);
		if (isValid(candidate)) {
			addPane(config, id, place);
			return;
		}
	}
	const neighbour = places[0] && findTabGroup(config, places[0].nearest);
	if (neighbour) insertTab(neighbour, id, neighbour.tabs.length);
	else appendToLayout(config, id);
}

// Puts the view back beside the nearest of `tabs`, its group's in order, that is in the layout: one
// before it, else one after it. False when none is.
function putInGroup(config: LayoutConfig, id: Id, tabs: readonly Id[]): boolean {
	const index = tabs.indexOf(id);
	const before = tabs.slice(0, index).reverse();
	for (const [i, tab] of [...before, ...tabs.slice(index + 1)].entries()) {
		const group = findTabGroup(config, tab);
		if (!group) continue;
		insertTab(group, id, group.tabs.indexOf(tab) + (i < before.length ? 1 : 0));
		return true;
	}
	return false;
}

// Where the group `group` of `origin` can go in `config`, best first: beside the nearest of its
// siblings on each side that has a view still docked or, when none has one, beside those of the
// split around it, and so on up. The one after it comes first: a pane that leaves gives it its space.
function panePlacesOf(
	config: LayoutConfig,
	origin: LayoutConfig,
	group: TabGroupConfig
): PanePlace[] {
	if (!config.root || !origin.root) return [];
	const docked = new Set(viewsOf(config.root));
	const known = new Set(viewsOf(origin.root));
	const parents = buildNodeParentMap(origin.root);
	for (let entry = parents.get(group); entry; entry = parents.get(entry.parent)) {
		const { parent, index } = entry;
		const siblings = parent.views.map((node, at) => {
			const size = (parent.splitPoints[at] ?? 1) - (parent.splitPoints[at - 1] ?? 0);
			const views = viewsOf(node);
			return { size, views, present: views.filter((view) => docked.has(view)) };
		});
		const { size } = siblings[index]!;
		const around = viewsOf(parent);
		const isDocked = ({ present }: { present: Id[] }) => present.length > 0;
		const after = siblings.slice(index + 1).find(isDocked);
		const before = siblings.slice(0, index).reverse().find(isDocked);
		const places = [after, before].flatMap((sibling): PanePlace[] => {
			if (!sibling) return [];
			const { views, present } = sibling;
			const isAfter = sibling === before;
			return [
				{
					nearest: present[isAfter ? present.length - 1 : 0]!,
					isBeside: (view) => views.includes(view) || !known.has(view),
					isWithin: (view) => around.includes(view) || !known.has(view),
					direction: parent.direction,
					isAfter,
					share: size / (size + sibling.size)
				}
			];
		});
		if (places.length > 0) return places;
	}
	return [];
}

// Gives the view a pane of its own at `place`: beside the largest node around `place.nearest` that
// holds only views it may be beside, in the split that node is in when it is the pane's own, else in a
// new one.
function addPane(config: LayoutConfig, id: Id, place: PanePlace): void {
	const { nearest, isBeside, isWithin, direction, isAfter, share } = place;
	const parents = buildNodeParentMap(config.root!);
	let node: NodeConfig = findTabGroup(config, nearest)!;
	let entry = parents.get(node);
	while (entry && viewsOf(entry.parent).every(isBeside)) {
		node = entry.parent;
		entry = parents.get(node);
	}
	const pane: TabGroupConfig = { tabs: [id], activeTabIndex: 0 };
	if (entry?.parent.direction === direction && viewsOf(entry.parent).every(isWithin)) {
		const { parent, index } = entry;
		const start = parent.splitPoints[index - 1] ?? 0;
		const end = parent.splitPoints[index] ?? 1;
		const width = (end - start) * share;
		parent.views.splice(index + (isAfter ? 1 : 0), 0, pane);
		parent.splitPoints.splice(index, 0, roundSplitPoint(isAfter ? end - width : start + width));
		return;
	}
	const split: SplitConfig = {
		direction,
		views: isAfter ? [node, pane] : [pane, node],
		splitPoints: [roundSplitPoint(isAfter ? 1 - share : share)]
	};
	if (entry) entry.parent.views[entry.index] = split;
	else config.root = split;
}

// The views of the tab groups under `node`, in reading order.
function viewsOf(node: NodeConfig): Id[] {
	return nodeConfigType(node) === 'tabGroup'
		? (node as TabGroupConfig).tabs
		: (node as SplitConfig).views.flatMap(viewsOf);
}

function insertTab(group: TabGroupConfig, id: Id, index: number): void {
	group.tabs.splice(index, 0, id);
	group.activeTabIndex = index;
}

function appendToLayout(config: LayoutConfig, id: Id): void {
	if (!config.root) {
		config.root = { tabs: [id], activeTabIndex: 0 };
		return;
	}
	const group = lastTabGroup(config.root);
	insertTab(group, id, group.tabs.length);
}
