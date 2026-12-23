import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const defaultTheme = readFileSync(join(import.meta.dirname, 'horizon-layout.css'), 'utf8');

function forcedColorsRules(): CSSStyleRule[] {
	const style = document.createElement('style');
	style.textContent = defaultTheme;
	document.head.append(style);
	try {
		const mediaRule = Array.from(style.sheet!.cssRules).find(
			(rule): rule is CSSMediaRule =>
				rule instanceof CSSMediaRule && rule.conditionText === '(forced-colors: active)'
		);
		return Array.from(mediaRule?.cssRules ?? []).filter(
			(rule): rule is CSSStyleRule => rule instanceof CSSStyleRule
		);
	} finally {
		style.remove();
	}
}

describe('forced colors in the default theme', () => {
	it('marks only the active tab with a system-color line', () => {
		const marker = forcedColorsRules().find(
			(rule) => rule.selectorText === '.horizon-layout-tabgroup__tab--active::after'
		);
		expect(marker?.style.getPropertyValue('border-block-end')).toMatch(/^2px solid highlight$/i);
	});

	it('uses the system highlight only for the current tab insertion marker', () => {
		const rules = forcedColorsRules();
		const marker = rules.find((rule) =>
			rule.selectorText
				.split(',')
				.some((selector) => selector.trim() === '.horizon-layout-tabgroup__tab-drop-hint--hover')
		);
		expect(marker?.style.getPropertyValue('background')?.toLowerCase()).toBe('highlight');
		expect(
			rules.some((rule) =>
				rule.selectorText
					.split(',')
					.some((selector) => selector.trim() === '.horizon-layout-tabgroup__tab-drop-hint')
			)
		).toBe(false);
	});

	it('uses a visible system color for hovered, dragging and keyboard-focused resize handles', () => {
		const selectors = [
			'.horizon-layout-split__resizer-handle:hover::before',
			'.horizon-layout-split__resizer-handle--active::before',
			'.horizon-layout-split__resizer-handle:focus-visible::before'
		];
		const rules = forcedColorsRules();
		for (const selector of selectors) {
			const handle = rules.find((rule) =>
				rule.selectorText.split(',').some((value) => value.trim() === selector)
			);
			expect(handle?.style.getPropertyValue('background')).toMatch(/^highlight$/i);
		}
	});
});
