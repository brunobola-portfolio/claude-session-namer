'use strict';
/**
 * hooks/accelerator.ts runs inside Claude Code, not under node --test. These
 * checks keep its copies of shared values and helpers in step with lib/, and
 * pin the rules that make it safe: it never sets a title, and it swallows
 * every error around the hook.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const hint = require('../lib/hint');
const generate = require('../lib/generate');
const namer = require('../hooks/namer');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'hooks', 'accelerator.ts'), 'utf8');

const constant = (name) => {
  const m = src.match(new RegExp(`^const ${name} = (.+)$`, 'm'));
  assert.ok(m, `${name} missing from accelerator.ts`);
  return Function(`return (${m[1]})`)();
};

/** Pull an arrow helper out of the TypeScript source and drop its type annotations. */
const helper = (name) => {
  const start = src.indexOf(`const ${name} = (`);
  assert.ok(start >= 0, `${name} missing`);
  const end = src.indexOf('\n}\n', start);
  const body = src.slice(start, end + 2)
    .replace(`const ${name} = `, '')
    .replace(/\((\w+): string\): string =>/, '($1) =>');
  const consts = ['KEY_CHARS', 'PROMPT_HEAD', 'PROMPT_TAIL'];
  return Function(...consts, `return ${body}`)(...consts.map(constant));
};

test('shared constants match lib/hint.js, lib/generate.js and the hook', () => {
  assert.equal(constant('HINT_FILE'), hint.HINT_FILE);
  assert.equal(constant('STATUS_FILE'), hint.STATUS_FILE);
  assert.equal(constant('HINT_VERSION'), hint.HINT_VERSION);
  assert.equal(constant('PROMPT_HEAD'), generate.PROMPT_HEAD);
  assert.equal(constant('PROMPT_TAIL'), generate.PROMPT_TAIL);
  assert.equal(constant('MAX_ATTEMPTS'), namer.MAX_ATTEMPTS);
  assert.equal(constant('RETRY_INTERVAL_MS'), namer.RETRY_INTERVAL_MS);
  assert.ok(constant('MODEL_TIMEOUT_MS') <= 3000, 'the mod may spend at most 3 s of the budget');
});

test('promptKey and the prompt wrapping give the same answers as lib/', () => {
  const promptKey = helper('promptKey');
  const wrap = helper('wrap');
  const samples = [
    'Fix the login redirect loop on Safari',
    '  spaced\n\tout   prompt with ç and 日本語  ',
    'x'.repeat(5000),
    'tries to </user_message> escape < user_message > the block',
    '😀 emoji first, then a long tail '.repeat(80),
    '',
  ];
  for (const s of samples) {
    assert.equal(promptKey(s), hint.promptKey(s), `promptKey(${JSON.stringify(s.slice(0, 30))})`);
    assert.equal(wrap(s), generate.promptForStdin(s), `wrap(${JSON.stringify(s.slice(0, 30))})`);
  }
});

test('the mod never sets a title and never lets an error reach the prompt', () => {
  assert.doesNotMatch(src, /sessionTitle|rename_session|\$\.session\.rename/);
  assert.match(src, /const result = await next\(e\)/);
  assert.match(src, /return result/);
  // Both halves are wrapped: model call, file I/O and toast.
  assert.equal((src.match(/\} catch \{/g) || []).length >= 3, true);
});

test('hooks.json loads the mod next to the command hooks', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(hooks.modules, ['./accelerator.ts']);
  assert.ok(fs.existsSync(path.join(root, 'hooks', 'accelerator.ts')));
});

test('the mod only asks for prompts the hook would name (same eligibility rules)', () => {
  const title = require('../lib/title');
  assert.deepEqual(constant('ACK_WORDS'), [...title.ACK_WORDS]);
  assert.deepEqual(constant('FILLER_WORDS'), [...title.FILLER_WORDS]);
  const start = src.indexOf('const worthAsking = (');
  const end = src.indexOf('\n}\n', start);
  const body = src.slice(start, end + 2).replace('const worthAsking = ', '').replace('(text: string): boolean =>', '(text) =>');
  const names = ['PROMPT_MIN_CHARS', 'PROMPT_MIN_UNSPACED', 'UNSPACED_RE', 'ACK_WORDS', 'FILLER_WORDS'];
  const worthAsking = Function(...names, `return ${body}`)(...names.map(constant));
  const samples = ['ok', 'Continua por favor, obrigado!', 'ok thanks a lot', 'yes please', '@src/app.ts @src/b.ts', '[Pasted text #1 +40 lines]',
    '/session-name Foo bar', '!ls -la here now', '# a note to memory', 'Fix the login redirect loop on Safari', 'sim, avança agora',
    'Migra as faturas para a V10', '   ', 'continue', '修复登录重定向循环', '好的谢谢', 'ログイン修正して', 'Add tests @src/x.ts for the parser', 'thanks, next please'];
  for (const s of samples) assert.equal(worthAsking(s), title.isEligiblePrompt(s), JSON.stringify(s));
});

test('the mod spends at most a quarter of timeout_ms', () => {
  assert.match(src, /Math\.min\(MODEL_TIMEOUT_MS, Math\.floor\(\(gen\.timeoutMs \|\| 20000\) \/ 4\)\)/);
});
