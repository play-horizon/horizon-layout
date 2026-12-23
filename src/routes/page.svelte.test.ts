/**
 * Component tests of the demo page (`+page.svelte`) in jsdom: how its controls change the main
 * layout. A popout window is an iframe's window, closed by firing its `pagehide` event.
 * @module
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';

/** Makes `window.open` return the window of a new iframe, and returns the iframes. */
function stubWindowOpen(): HTMLIFrameElement[] {
	const frames: HTMLIFrameElement[] = [];
	vi.spyOn(window, 'open').mockImplementation(() => {
		const frame = document.createElement('iframe');
		document.body.append(frame);
		frames.push(frame);
		return frame.contentWindow;
	});
	return frames;
}

function tabTitles(): string[] {
	return screen.getAllByRole('tab').map((tab) => tab.textContent.trim());
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	localStorage.clear();
	for (const frame of document.querySelectorAll('iframe')) frame.remove();
});

describe('demo page', () => {
	it('puts a blocked popout back where it was and names the view', async () => {
		vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
		vi.spyOn(window, 'open').mockReturnValue(null);
		render(Page);
		flushSync();

		const controls = screen.getByRole('group', { name: 'Getting started' });
		await fireEvent.click(within(controls).getByRole('button', { name: 'Pop out' }));
		await tick();
		expect(screen.queryByRole('tab', { name: 'Getting started' })).toBeNull();

		vi.advanceTimersByTime(600);
		await tick();
		flushSync();

		const restored = screen.getByRole('tab', { name: 'Getting started' });
		const tabs = restored.closest('.horizon-layout-tabgroup__tabs')!;
		expect([...tabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim())).toEqual(
			['Getting started', 'Usage']
		);
		expect(restored.getAttribute('aria-selected')).toBe('true');
		expect(screen.getByRole('status').textContent.trim()).toBe(
			'The browser blocked the Getting started window.'
		);
	});

	it('stops saying a popout was blocked when the view is popped out again', async () => {
		vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
		vi.spyOn(window, 'open').mockReturnValue(null);
		render(Page);
		flushSync();
		const status = screen.getByRole('status');
		expect(status.textContent.trim()).toBe('');

		const popOut = async () => {
			const controls = screen.getByRole('group', { name: 'Getting started' });
			await fireEvent.click(within(controls).getByRole('button', { name: 'Pop out' }));
			await tick();
		};
		await popOut();
		vi.advanceTimersByTime(600);
		await tick();
		expect(status.textContent).toContain('Getting started');

		stubWindowOpen();
		await popOut();
		expect(status.textContent.trim()).toBe('');
	});

	it('names every view of a saved layout whose popout is blocked', async () => {
		vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
		vi.spyOn(window, 'open').mockReturnValue(null);
		localStorage.setItem(
			'horizon-layout-demo-state',
			JSON.stringify({
				persist: true,
				config: {
					root: { tabs: ['nested'], activeTabIndex: 0 },
					popouts: ['page-5', 'page-6']
				},
				pages: [
					{ id: 'nested', title: 'Nested layout', kind: 'nested', persistent: true },
					{ id: 'page-5', title: 'Page 5', kind: 'blank' },
					{ id: 'page-6', title: 'Page 6', kind: 'blank' }
				],
				theme: 'nord'
			})
		);
		render(Page);
		await tick();
		vi.advanceTimersByTime(600);
		await tick();

		const messages = [...screen.getByRole('status').querySelectorAll('p')];
		expect(messages.map((message) => message.textContent.trim()).sort()).toEqual([
			'The browser blocked the Page 5 window.',
			'The browser blocked the Page 6 window.'
		]);
	});

	it('puts a popped-out pane back in a pane of its own when its window closes', async () => {
		const frames = stubWindowOpen();
		render(Page);
		flushSync();

		const controls = screen.getByRole('group', { name: 'Nested layout' });
		await fireEvent.click(within(controls).getByRole('button', { name: 'Pop out' }));
		await tick();
		expect(tabTitles()).not.toContain('Nested layout');
		expect(frames).toHaveLength(1);

		frames[0]!.contentWindow!.dispatchEvent(new Event('pagehide'));
		await tick();
		const restored = screen.getByRole('tab', { name: 'Nested layout' });
		const tabs = restored.closest('.horizon-layout-tabgroup__tabs')!;
		expect(within(tabs as HTMLElement).getAllByRole('tab')).toHaveLength(1);
	});

	it('docks a floating group at the end of the layout with its button, focusing its tab list', async () => {
		render(Page);
		flushSync();
		const frame = screen.getByRole('dialog', { name: 'Floating panel, floating panel' });
		// On floating groups only.
		expect(screen.getAllByRole('button', { name: 'Dock in the layout' })).toHaveLength(1);

		await fireEvent.click(within(frame).getByRole('button', { name: 'Dock in the layout' }));
		await tick();
		await tick();

		expect(screen.queryByRole('dialog', { name: 'Floating panel, floating panel' })).toBeNull();
		const tab = screen.getByRole('tab', { name: 'Floating panel' });
		const tabs = [
			...tab.closest('.horizon-layout-tabgroup__tabs')!.querySelectorAll('[role="tab"]')
		];
		expect(tabs.at(-1)).toBe(tab);
		expect(tab.getAttribute('aria-selected')).toBe('true');
		expect(document.activeElement?.getAttribute('aria-owns')?.split(' ')).toContain(tab.id);
	});

	it('keeps the nested layout mounted when another page is removed', async () => {
		render(Page);
		flushSync();
		const theme = screen.getByRole('combobox', {
			name: 'Nested layout theme'
		}) as HTMLSelectElement;
		await fireEvent.change(theme, { target: { value: 'light' } });

		await fireEvent.click(screen.getByLabelText('Remove Files'));
		await tick();
		expect(screen.getByRole('combobox', { name: 'Nested layout theme' })).toBe(theme);
		expect(theme.value).toBe('light');
	});

	it('resets the constraints with the layout, which they could make invalid', async () => {
		render(Page);
		// The sidebar's fields come first; the nested layout's page has fields of its own.
		const minWidth = screen.getAllByLabelText('Min width ratio')[0] as HTMLInputElement;
		const maxDepth = screen.getAllByLabelText('Max split depth')[0] as HTMLInputElement;
		await fireEvent.change(minWidth, { target: { value: '0.3' } });
		await fireEvent.change(maxDepth, { target: { value: '9' } });

		await fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
		flushSync();

		expect(minWidth.value).toBe('0.1');
		expect(maxDepth.value).toBe('6');
		expect(screen.getAllByRole('tablist').length).toBeGreaterThan(0);
	});

	it('restores the saved state once mounted', async () => {
		localStorage.setItem(
			'horizon-layout-demo-state',
			JSON.stringify({
				persist: true,
				config: { root: { tabs: ['nested', 'page-4'], activeTabIndex: 1 } },
				pages: [
					{ id: 'nested', title: 'Nested layout', kind: 'nested', persistent: true },
					{ id: 'page-4', title: 'Page 4', kind: 'blank' }
				],
				theme: 'nord'
			})
		);
		render(Page);
		await tick();

		expect(tabTitles()).toEqual(['Nested layout', 'Page 4']);
		const save = screen.getByRole('checkbox', { name: 'Save to localStorage' }) as HTMLInputElement;
		expect(save.checked).toBe(true);
		expect((screen.getByRole('combobox', { name: 'Theme' }) as HTMLSelectElement).value).toBe(
			'nord'
		);
	});

	it('saves the state while saving is on, and forgets it when turned off', async () => {
		vi.useFakeTimers();
		render(Page);
		const save = screen.getByRole('checkbox', { name: 'Save to localStorage' });

		await fireEvent.click(save);
		await vi.advanceTimersByTimeAsync(250);
		const saved = JSON.parse(localStorage.getItem('horizon-layout-demo-state')!);
		expect(saved.persist).toBe(true);
		expect(saved.theme).toBe('dark');

		await fireEvent.click(screen.getByLabelText('Remove Usage'));
		await fireEvent.click(save);
		await vi.advanceTimersByTimeAsync(250);
		expect(localStorage.getItem('horizon-layout-demo-state')).toBeNull();
	});
});
