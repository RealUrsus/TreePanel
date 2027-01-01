// The body of the plugin's own notes in `.Tree Panel`: a line saying what the
// note is, then JSON in a code block. Pure logic, unit tested in test/notebody.test.js.

export const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

export const noteBody = (header: string, data: unknown): string => `${header}\n\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\`\n`;

// The JSON object in a note body, or null when there is none with this
// `format`. Callers must never write over a body that gives null (it may be
// newer, or edited).
export function parseNoteBody(body: unknown, format: number): Record<string, unknown> | null {
	if (typeof body !== 'string') return null;
	const start = body.indexOf('{');
	const end = body.lastIndexOf('}');
	if (start < 0 || end < start) return null;
	try {
		const data: unknown = JSON.parse(body.slice(start, end + 1));
		return isObject(data) && data.format === format ? data : null;
	} catch (_e) {
		return null; // edited by hand
	}
}
