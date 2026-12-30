/**
 * The depth of a docked layout tree, for the demo's keyboard actions and its constraint fields.
 * @module
 */
import type { NodeConfig, SplitConfig } from '#lib/types.js';
import { nodeConfigType } from '#lib/utils.js';

/** How deep `node` nests, counted in tab groups as `maxDepth` counts it (a lone tab group is 1). */
export function depthOf(node: NodeConfig): number {
	if (nodeConfigType(node) === 'tabGroup') return 1;
	return 1 + Math.max(...(node as SplitConfig).views.map(depthOf));
}
