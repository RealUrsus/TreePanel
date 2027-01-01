// The panel's fonts and colors, from the settings. What the user types ends up in
// CSS, so only safe characters get through. Pure logic, unit tested in test/look.test.js.
import { Settings } from './types';

const FONT_STACKS: Record<string, string> = {
	system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
	sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
	serif: "Georgia, 'Times New Roman', Times, serif",
	mono: "'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
	inter: "Inter, 'Segoe UI', system-ui, sans-serif",
	segoe: "'Segoe UI', Tahoma, sans-serif",
	verdana: 'Verdana, Geneva, sans-serif',
	cascadia: "'Cascadia Code', 'Cascadia Mono', Consolas, monospace",
	jetbrains: "'JetBrains Mono', Consolas, monospace",
};

// Returns the CSS font-family to use, or '' to keep Joplin's own font. A custom
// name typed in the settings wins over the list. Only plain font-name characters
// are allowed, so nothing typed there can break out of the CSS declaration.
export function fontFamilyFrom(s: Pick<Settings, 'customFontFamily' | 'fontFamily'>): string {
	const custom = String(s.customFontFamily || '').replace(/[^\p{L}\p{N} ,'"._-]/gu, '').trim();
	if (custom) return custom;
	return FONT_STACKS[s.fontFamily] || '';
}

// Palettes taken from Joplin's own themes: background, text, faded text, divider, selection.
const THEMES: Record<string, { bg: string; text: string; faded: string; divider: string; selected: string }> = {
	light: { bg: '#ffffff', text: '#32373F', faded: '#627184', divider: '#dddddd', selected: '#e5e5e5' },
	dark: { bg: '#1D2024', text: '#dddddd', faded: '#999999', divider: '#555555', selected: '#616161' },
	oledDark: { bg: '#000000', text: '#dddddd', faded: '#777777', divider: '#3D444E', selected: '#616161' },
	solarizedLight: { bg: '#fdf6e3', text: '#657b83', faded: '#839496', divider: '#eee8d5', selected: '#eee8d5' },
	solarizedDark: { bg: '#002b36', text: '#839496', faded: '#657b83', divider: '#586e75', selected: '#073642' },
	dracula: { bg: '#282a36', text: '#f8f8f2', faded: '#6272a4', divider: '#bd93f9', selected: '#44475a' },
	nord: { bg: '#2e3440', text: '#e5e9f0', faded: '#d8dee9', divider: '#5e81ac', selected: '#81a1c1' },
	aritimDark: { bg: '#10151a', text: '#d3dae3', faded: '#666a73', divider: '#141a21', selected: '#2b5278' },
};

// Accepts #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() and nothing else, so a typed
// value can never escape the CSS declaration it ends up in.
export function cleanColor(value: unknown): string {
	const v = String(value || '').trim();
	if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v;
	if (/^rgba?\(\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*){2,3}\)$/i.test(v)) return v;
	return '';
}

// CSS variables for the panel's colors.
// A custom text or background color is applied on top of the chosen theme, and
// the secondary colors (faded text, divider, selection, hover) are derived from it.
export function themeVarsFrom(s: Pick<Settings, 'theme' | 'textColor' | 'backgroundColor'>): Record<string, string> {
	const base = THEMES[s.theme];
	// No fixed palette: the Tree Panel theme, the colors of Joplin's own sidebar.
	// Unknown values (the old 'sidebar' and the removed 'joplin') get it too.
	const customText = cleanColor(s.textColor);
	const customBg = cleanColor(s.backgroundColor);

	// The real Joplin theme colors are only known to the panel, so they are
	// referenced through CSS variables there.
	const defaultBg = 'var(--joplin-background-color2, var(--joplin-background-color))';
	const defaultText = 'var(--joplin-color2, var(--joplin-color))';
	const bg = customBg || (base ? base.bg : defaultBg);
	const text = customText || (base ? base.text : defaultText);
	const custom = !!(customText || customBg);
	const mix = (pct: number, other: string) => `color-mix(in srgb, ${text} ${pct}%, ${other})`;

	const vars: Record<string, string> = {
		'--joplin-color-faded': base && !custom ? base.faded : mix(65, bg),
		'--joplin-divider-color': base && !custom ? base.divider : mix(18, bg),
		'--joplin-selected-color': custom ? mix(20, bg) : (base ? base.selected : 'var(--joplin-selected-color2, var(--joplin-selected-color))'),
		'--joplin-background-color-hover3': mix(10, 'transparent'),
		'--joplin-background-color3': mix(6, 'transparent'),
	};
	vars['--joplin-background-color'] = bg;
	vars['--joplin-color'] = text;
	return vars;
}
