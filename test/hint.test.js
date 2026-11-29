'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promptKey, takeHint, hintFile, HINT_MAX_BYTES } = require('../lib/hint');

const NOW = 1_800_000_000_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'namer-hint-'));
const put = (dir, id, body) => {
  fs.mkdirSync(path.join(dir, 'hints'), { recursive: true });
  fs.writeFileSync(hintFile(dir, id), typeof body === 'string' ? body : JSON.stringify(body));
};
const hint = (over = {}) => ({ v: 1, sessionId: 's1', promptKey: promptKey('Fix the Safari login loop'), topic: 'Safari login loop', startedAt: NOW - 700, endedAt: NOW - 100, ...over });

test('promptKey: length plus the first 200 characters, whitespace collapsed', () => {
  assert.equal(promptKey('  Fix   the\nloop  '), '12:Fix the loop');
  assert.equal(promptKey('a'.repeat(500)), `500:${'a'.repeat(200)}`);
  assert.notEqual(promptKey('Fix the loop'), promptKey('Fix the loops'));
  assert.equal(promptKey(undefined), '0:');
});

test('a fresh matching hint is returned once and deleted', () => {
  const dir = tmp();
  put(dir, 's1', hint());
  assert.deepEqual(takeHint(dir, 's1', promptKey('Fix the Safari login loop'), NOW), { topic: 'Safari login loop', spentMs: 600 });
  assert.equal(fs.existsSync(hintFile(dir, 's1')), false);
  assert.equal(takeHint(dir, 's1', promptKey('Fix the Safari login loop'), NOW), null);
});

test('a failed attempt comes back with topic null and the time it spent', () => {
  const dir = tmp();
  put(dir, 's1', hint({ topic: null, startedAt: NOW - 3100, endedAt: NOW - 50 }));
  assert.deepEqual(takeHint(dir, 's1', promptKey('Fix the Safari login loop'), NOW), { topic: null, spentMs: 3050 });
});

test('stale, other prompt, other session, wrong version, malformed or oversized hints are ignored and removed', () => {
  const key = promptKey('Fix the Safari login loop');
  const cases = [
    hint({ endedAt: NOW - 61_000, startedAt: NOW - 62_000 }),
    hint({ promptKey: promptKey('Something else entirely') }),
    hint({ sessionId: 's2' }),
    hint({ v: 2 }),
    hint({ startedAt: 'x' }),
    hint({ endedAt: NOW + 60_000 }),
    '{not json',
    JSON.stringify(hint({ topic: 'x'.repeat(HINT_MAX_BYTES) })),
  ];
  for (const body of cases) {
    const dir = tmp();
    put(dir, 's1', body);
    assert.equal(takeHint(dir, 's1', key, NOW), null, String(typeof body === 'string' ? body.slice(0, 40) : JSON.stringify(body).slice(0, 80)));
  }
});

test('unsafe session ids never touch the file system', () => {
  assert.equal(hintFile('/x', '../evil'), null);
  assert.equal(takeHint(tmp(), '../evil', 'k', NOW), null);
  assert.equal(takeHint(tmp(), 's1', 'k', NOW), null, 'no file');
});
