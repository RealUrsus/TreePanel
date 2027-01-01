// Reading errors of unknown shape: Joplin passes its own on to plugins as plain
// objects. Pure logic, unit tested in test/errors.test.js.

const field = (e: unknown, name: string): unknown => (e ? (e as Record<string, unknown>)[name] : undefined);

export const errorText = (e: unknown): string => String(field(e, 'message') || e);

// Joplin's data API answers "Not Found" (404) for an item that does not exist.
export const isNotFound = (e: unknown): boolean => field(e, 'httpCode') === 404 || field(e, 'code') === 404 || /not\s*found/i.test(errorText(e));
