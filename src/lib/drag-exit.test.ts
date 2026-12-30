/**
 * Unit tests of `trackDragExit` (drag-exit.ts): a drag let go outside its window told by its
 * position or, on Linux, by the time since it left the window, and the drags that end inside.
 * @module
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackDragExit, type DragExit } from './drag-exit.ts';

let exit: DragExit;

// jsdom has no `DragEvent`: a mouse event carries what is read of one. Its window is 1024 × 768 px.
function drag(type: string, init: MouseEventInit = {}): DragEvent {
	return new MouseEvent(type, { bubbles: true, ...init }) as DragEvent;
}

const inside = drag('dragend', { clientX: 1023, clientY: 767 });

/** Follows a drag on the platform `platform`, over an element whose drop zone keeps the events. */
function follow(platform: string): HTMLElement {
	vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
	exit = trackDragExit(window);
	const zone = document.body.appendChild(document.createElement('div'));
	for (const type of ['dragenter', 'dragover', 'dragleave']) {
		zone.addEventListener(type, (event) => event.stopPropagation());
	}
	return zone;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	exit.stop();
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

describe('trackDragExit', () => {
	it.each([
		[-1, 10],
		[10, -1],
		[1024, 10],
		[10, 768]
	])('tells a drag that ends at %i, %i outside', (clientX, clientY) => {
		follow('Win32');
		expect(exit.isOutside(drag('dragend', { clientX, clientY }))).toBe(true);
		expect(exit.isOutside(inside)).toBe(false);
	});

	it('tells on Linux a drag that left the window a while before it ended', () => {
		const zone = follow('Linux x86_64');
		zone.dispatchEvent(drag('dragover'));
		zone.dispatchEvent(drag('dragleave'));
		vi.advanceTimersByTime(19);
		expect(exit.isOutside(inside)).toBe(false);
		vi.advanceTimersByTime(1);
		expect(exit.isOutside(inside)).toBe(true);
	});

	it('tells nothing of one that ends inside while the page is busy', () => {
		const zone = follow('Linux x86_64');
		zone.dispatchEvent(drag('dragleave'));
		// The page's own work, during which no timer runs, kept the `dragend` waiting.
		const later = performance.now() + 60;
		vi.spyOn(performance, 'now').mockReturnValue(later);
		expect(exit.isOutside(inside)).toBe(false);
	});

	it.each([
		['dragenter', 5],
		['dragover', 5],
		['dragenter', 100],
		['dragover', 100]
	])('tells nothing of one that came back (%s) after %i ms', (type, outside) => {
		const zone = follow('Linux x86_64');
		zone.dispatchEvent(drag('dragleave'));
		vi.advanceTimersByTime(outside);
		zone.dispatchEvent(drag(type));
		vi.advanceTimersByTime(100);
		expect(exit.isOutside(inside)).toBe(false);
	});

	it('tells nothing of one that only left an element for another', () => {
		const zone = follow('Linux x86_64');
		zone.dispatchEvent(drag('dragleave', { relatedTarget: document.body }));
		vi.advanceTimersByTime(100);
		expect(exit.isOutside(inside)).toBe(false);
	});

	it('goes by the position alone where it is always right', () => {
		const zone = follow('MacIntel');
		zone.dispatchEvent(drag('dragleave'));
		vi.advanceTimersByTime(500);
		expect(exit.isOutside(inside)).toBe(false);
	});

	it('follows nothing once stopped', () => {
		const zone = follow('Linux x86_64');
		exit.stop();
		zone.dispatchEvent(drag('dragleave'));
		vi.advanceTimersByTime(100);
		expect(exit.isOutside(inside)).toBe(false);
	});
});
