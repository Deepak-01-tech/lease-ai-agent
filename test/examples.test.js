'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSettings } = require('../src/settings.js');

const FOLDER = path.join(__dirname, '..', 'examples');
const files = fs.readdirSync(FOLDER).filter(f => f.endsWith('.json'));

test('there is a ready-made settings file for each way to connect', () => assert.deepEqual(files.sort(), ['claude-code-login.json', 'local-model.json', 'your-agent-web-address.json']));

for (const file of files) {
  test(`examples/${file} loads as it is, with all 27 questions and no key in the file`, () => {
    const s = loadSettings(path.join(FOLDER, file));
    assert.equal(s.pack.tests.length, 27);
    assert.ok(s.instructions);
    assert.ok(s.judge);
    assert.doesNotMatch(fs.readFileSync(path.join(FOLDER, file), 'utf8'), /sk-ant|Bearer (?!\$\{)/);
  });
}
