const assert = require('assert');
const { cleanColor, fontFamilyFrom, themeVarsFrom } = require('../.test-build/look.js');

// Nothing typed in the settings can leave the CSS declaration it ends up in.
for (const ok of ['#abc', '#a1b2c3', '#a1b2c3d4', 'rgb(1, 2, 3)', 'rgba(1,2,3,0.5)']) assert.strictEqual(cleanColor(` ${ok} `), ok);
for (const bad of ['', undefined, 'red', '#12', '#fff; color: red', 'rgb(1,2,3);}', 'url(x)', 'var(--x)']) assert.strictEqual(cleanColor(bad), '', String(bad));
assert.strictEqual(fontFamilyFrom({ customFontFamily: 'My Font;} body{', fontFamily: 'mono' }), 'My Font body');
assert.strictEqual(fontFamilyFrom({ customFontFamily: '', fontFamily: 'verdana' }), 'Verdana, Geneva, sans-serif');
assert.strictEqual(fontFamilyFrom({ customFontFamily: '', fontFamily: '' }), '', "Joplin's own");

const vars = (theme, textColor = '', backgroundColor = '') => themeVarsFrom({ theme, textColor, backgroundColor });
assert.strictEqual(vars('nord')['--joplin-background-color'], '#2e3440');
assert(vars('treePanel')['--joplin-color'].startsWith('var(--joplin-color2'), 'the default theme follows Joplin');
assert.deepStrictEqual(vars('sidebar'), vars('treePanel'), 'an unknown theme is the default one');
assert.strictEqual(vars('nord', '#123456')['--joplin-color'], '#123456');
assert.strictEqual(vars('nord', 'bad;')['--joplin-color'], '#e5e9f0');

console.log('look tests passed');
