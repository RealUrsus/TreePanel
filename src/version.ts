// Compares Joplin versions ("3.7.10", "3.8.6-dev"). Pure, tested in test/sharing.test.js.
export function versionAtLeast(version: string, wanted: string): boolean {
	const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
	const a = parts(version), b = parts(wanted);
	for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
	return true;
}
