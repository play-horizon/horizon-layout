/**
 * Whether the browser drag of a tab ended outside its window ({@link trackDragExit}). Browsers
 * don't say: `dropEffect` can stay `move` when the pointer leaves the window straight from a drop
 * zone (Chromium on X11), and on Wayland, where a page can't know what happens outside its window,
 * the `dragend` carries the last position seen in it. Internal to HorizonLayout.
 * @module
 */

/**
 * How long (ms) a drag must have been out of the window to count as outside. A drag that ends
 * inside, let go or cancelled, fires a `dragleave` too, right before its `dragend`; the quickest
 * flick out of the window ends 24 ms after it, in Chromium on Wayland.
 */
const MIN_TIME_OUTSIDE_MS = 20;

/** A drag being followed. */
export interface DragExit {
	/** Whether the drag, which `end` ended, was let go or cancelled outside the window. */
	isOutside(end: DragEvent): boolean;
	/** Stops following the drag. */
	stop(): void;
}

/** Follows a drag that starts in `own`, the window of the document that holds the dragged element. */
export function trackDragExit(own: Window): DragExit {
	// Wayland is Linux's. Elsewhere the position is right, and the time says nothing: macOS holds the
	// `dragend` back while the drag image slides home.
	const isPositionSure = !own.navigator.platform.startsWith('Linux');
	/** Whether the drag has been out of the window for long enough. */
	let isOut = false;
	// A timer, not the time of the `dragend`: when the page is slow to come to the two events, the
	// `dragend` that waits runs before the timer. A quick exit is missed then, which is better than a
	// drag that ends inside taken for one.
	let outTimer: ReturnType<typeof setTimeout> | undefined;

	const onOver = () => {
		clearTimeout(outTimer);
		isOut = false;
	};
	const onLeave = (event: DragEvent) => {
		// Leaving an element for another names the other.
		if (event.relatedTarget !== null) return;
		clearTimeout(outTimer);
		outTimer = setTimeout(() => (isOut = true), MIN_TIME_OUTSIDE_MS);
	};
	// Before the drop zones, which stop these events.
	own.addEventListener('dragleave', onLeave, true);
	own.addEventListener('dragenter', onOver, true);
	own.addEventListener('dragover', onOver, true);

	return {
		isOutside({ clientX, clientY }) {
			if (clientX < 0 || clientY < 0 || clientX >= own.innerWidth || clientY >= own.innerHeight) {
				return true;
			}
			return !isPositionSure && isOut;
		},
		stop() {
			onOver();
			own.removeEventListener('dragleave', onLeave, true);
			own.removeEventListener('dragenter', onOver, true);
			own.removeEventListener('dragover', onOver, true);
		}
	};
}
