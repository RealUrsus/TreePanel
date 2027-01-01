const assert = require('assert');
const { errorText, isNotFound } = require('../.test-build/errors.js');

assert.strictEqual(errorText(new Error('broken')), 'broken');
assert.strictEqual(errorText({ message: 'plain object' }), 'plain object');
assert.strictEqual(errorText('just text'), 'just text');
assert.strictEqual(errorText(undefined), 'undefined');
assert.strictEqual(errorText(null), 'null');

assert(isNotFound({ httpCode: 404 }) && isNotFound({ code: 404 }) && isNotFound(new Error('Not Found')) && isNotFound('NotFound'));
assert(!isNotFound(new Error('disk is full')) && !isNotFound({ httpCode: 500 }) && !isNotFound(null) && !isNotFound(undefined));

console.log('errors tests passed');
