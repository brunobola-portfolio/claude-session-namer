'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { recentUserText } = require('../lib/transcript');

const write = (rows, prefix = '') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'namer-tr-'));
  const file = path.join(dir, 't.jsonl');
  fs.writeFileSync(file, prefix + rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n');
  return file;
};
const user = (content, extra = {}) => ({ type: 'user', message: { role: 'user', content }, ...extra });

test('keeps what the person typed, oldest first, and skips everything else', () => {
  const file = write([
    user('Add pagination to the customers list'),
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Sure, here is a long plan' }] } },
    user([{ type: 'tool_result', tool_use_id: 't1', content: 'file contents that are long enough' }]),
    user('<system-reminder>internal note that is long enough</system-reminder>', { isMeta: true }),
    user('<task-notification><task-id>x</task-id></task-notification>', { origin: { kind: 'task-notification' } }),
    user('<command-name>/session-name</command-name><command-message>session-name</command-message><command-args>--regenerate</command-args>'),
    user('ok'),
    user('Summary of the conversation so far, long enough', { isCompactSummary: true }),
    user([{ type: 'text', text: 'Now switch the export to CSV with headers' }, { type: 'image', source: {} }]),
    '{broken json',
  ]);
  assert.equal(recentUserText(file), 'Add pagination to the customers list\n\nNow switch the export to CSV with headers');
});

test('strips reminders around a typed message', () => {
  const file = write([user('<system-reminder>ctx</system-reminder>\nRefactor the invoice exporter please')]);
  assert.equal(recentUserText(file), 'Refactor the invoice exporter please');
});

test('bounded: at most 6 messages and 1,800 characters, newest kept', () => {
  const rows = Array.from({ length: 10 }, (_, i) => user(`Message number ${i} about the billing module`));
  assert.equal(recentUserText(write(rows)).split('\n\n').length, 6);
  assert.match(recentUserText(write(rows)), /^Message number 4/);
  const big = recentUserText(write([user('x '.repeat(5000)), user('Final message about the export job')]));
  assert.ok(big.length <= 1802, String(big.length));
  assert.match(big, /Final message about the export job$/);
});

test('reads only the tail of a huge file and drops the cut first line', () => {
  const filler = JSON.stringify(user('Old message that must not be read at all')) + '\n';
  const recent = user('Recent message about the deploy pipeline');
  const file = write([recent], filler.repeat(40));
  // The last line plus a fragment of the one before it, which must be dropped.
  const maxBytes = Buffer.byteLength(JSON.stringify(recent)) + 1 + 20;
  assert.equal(recentUserText(file, { maxBytes }), 'Recent message about the deploy pipeline');
});

test('missing, empty or unusable transcripts give null', () => {
  assert.equal(recentUserText(undefined), null);
  assert.equal(recentUserText(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'namer-tr-')), 'does-not-exist.jsonl')), null);
  assert.equal(recentUserText(write([])), null);
  assert.equal(recentUserText(write([user('ok'), user([{ type: 'tool_result', content: 'x' }])])), null);
});

test('a typed message that starts with a tag is kept; a lone unknown tag block is not', () => {
  const file = write([
    user('<Button> does not re-render after the theme changes'),
    user('<host-plumbing-note>something long enough to pass</host-plumbing-note>'),
  ]);
  assert.equal(recentUserText(file), '<Button> does not re-render after the theme changes');
});
