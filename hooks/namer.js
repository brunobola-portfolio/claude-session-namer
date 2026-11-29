#!/usr/bin/env node
'use strict';
/**
 * Hook entry point: `node namer.js <SessionStart|UserPromptSubmit>`.
 * Reads the hook JSON from stdin, prints a JSON object with
 * hookSpecificOutput.sessionTitle when a title should change, nothing
 * otherwise. Always exits 0.
 */
const childProcess = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../lib/config');
const state = require('../lib/state');
const hints = require('../lib/hint');
const transcript = require('../lib/transcript');
const title = require('../lib/title');
const { generateTopic, buildSystemPrompt } = require('../lib/generate');

const STATE_VERSION = 1;
const MAX_ATTEMPTS = 3;
const RETRY_INTERVAL_MS = 60_000;
const EVENTS = new Set(['SessionStart', 'UserPromptSubmit']);
/** How many later prompts re-emit the final title (VS Code may overwrite it once with its own auto-title). */
const REASSERTS = 2;
/** CLAUDE_CODE_ENTRYPOINT value of `claude -p` (headless) sessions. */
const HEADLESS_ENTRYPOINT = 'sdk-cli';

/**
 * True when this hook is being run by OpenAI Codex (which can install Claude
 * Code plugins) rather than by Claude Code. Positive Codex markers only, so
 * Claude Code input can never match:
 *   - Codex transcripts are `.../sessions/YYYY/MM/DD/rollout-<ts>-<id>.jsonl`;
 *     Claude Code transcripts are `<session-uuid>.jsonl`.
 *   - Codex adds `turn_id` and `model` to UserPromptSubmit (Codex extensions);
 *     Claude Code sends neither on that event.
 * Codex users should use adapters/codex instead.
 */
function isCodexInput(input) {
  const tp = typeof input.transcript_path === 'string' ? input.transcript_path : '';
  const base = tp.replace(/\\/g, '/').split('/').pop() || '';
  if (/^rollout-.+\.jsonl$/.test(base)) return true;
  return typeof input.turn_id === 'string' && input.turn_id !== '' && typeof input.model === 'string';
}

/**
 * Grok Build runs Claude Code plugins' hooks too (it finds them under
 * ~/.claude/plugins). Its payload carries camelCase twins (`hookEventName`,
 * `sessionId`) and `workspaceRoot`, which Claude Code never sends. Grok has its
 * own adapter, so this plugin steps aside instead of spending a model call.
 */
function isGrokInput(input) {
  return typeof input.workspaceRoot === 'string' || typeof input.hookEventName === 'string' || typeof input.promptId === 'string';
}

const output = (event, sessionTitle) => ({ hookSpecificOutput: { hookEventName: event, sessionTitle } });

/**
 * Recognise `/session-name ...` prompts (the plugin's own slash command; the
 * hook sees it before Claude does, and Claude Code passes plugin commands
 * through as `/session-name` or `/session-namer:session-name`).
 * @returns {{kind:'set',topic:string}|{kind:'regenerate'}|{kind:'other'}|null}
 */
function parseCommand(prompt) {
  if (typeof prompt !== 'string') return null;
  const m = prompt.trim().match(/^\/(?:session-namer:)?session-name(?:\s+([\s\S]*))?$/i);
  if (!m) return null;
  const arg = (m[1] || '').trim();
  if (!arg || /^--?regenerate$/i.test(arg)) return { kind: 'regenerate' };
  if (/^-/.test(arg)) return { kind: 'other' };
  const topic = title.sanitizeTopic(arg) || title.trimAtWord(title.sanitizeProject(arg), 60);
  return topic ? { kind: 'set', topic } : { kind: 'regenerate' };
}

/** Run `git <args>` in cwd, returning trimmed stdout or null. Never throws. */
function defaultGit(cwd) {
  return (args) => {
    try {
      const r = childProcess.spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 2000, windowsHide: true });
      return r.status === 0 ? r.stdout.trim() : null;
    } catch {
      return null;
    }
  };
}

/**
 * True when cwd is the user's home folder. Its name ("bruno") is not a
 * project, so sessions opened there are titled with the topic alone.
 * HOME, USERPROFILE and the OS answer are all accepted (Git Bash sets HOME
 * to a POSIX-style path on Windows); case-insensitive on Windows.
 */
function isHomeDir(cwd, env, platform = process.platform) {
  const norm = (p) => {
    const s = path.resolve(String(p)).replace(/[\\/]+$/, '');
    return platform === 'win32' ? s.toLowerCase() : s;
  };
  let here;
  try { here = norm(cwd); } catch { return false; }
  let osHome = '';
  try { osHome = os.homedir(); } catch { /* none */ }
  return [env.HOME, env.USERPROFILE, osHome].some((h) => {
    if (typeof h !== 'string' || !h.trim()) return false;
    try { return norm(h) === here; } catch { return false; }
  });
}

function repoRootFrom(cwd, git) {
  try {
    return git(['rev-parse', '--show-toplevel']) || null;
  } catch {
    return null;
  }
}

/**
 * @param {string} event
 * @param {object} input hook JSON
 * @param {{env?:object, git?:Function, generate?:Function, now?:Function}} deps
 * @returns {Promise<object|null>}
 */
async function run(event, input, deps = {}) {
  if (!EVENTS.has(event) || !input || typeof input !== 'object') return null;
  const env = deps.env || process.env;
  if (env.SESSION_NAMER_NESTED === '1') return null;
  if (isCodexInput(input) || isGrokInput(input)) return null;
  const headless = env.CLAUDE_CODE_ENTRYPOINT === HEADLESS_ENTRYPOINT;
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const git = deps.git || defaultGit(cwd);
  const now = deps.now || Date.now;
  const generate = deps.generate || generateTopic;
  const sessionId = String(input.session_id || '');
  if (!sessionId) return null;

  const repoRoot = repoRootFrom(cwd, git);
  const cfg = loadConfig({ env, repoRoot });
  if (!cfg.enabled) return null;
  if (headless && !cfg.nameHeadless) return null;

  const dir = state.stateDir(env);
  const log = (msg) => state.appendLog(dir, `${event} ${sessionId.slice(0, 8)} ${msg}`);
  const atHome = !repoRoot && !cfg.projectOverride && isHomeDir(cwd, env);
  // Empty at home: the provisional title is skipped and the final one is the topic alone.
  const project = atHome ? '' : title.resolveProject({ cwd, projectSource: cfg.projectSource, git, override: cfg.projectOverride });
  // What the mod accelerator needs to ask the same question the hook would.
  const gen = { model: cfg.model, system: buildSystemPrompt(cfg.titleInstructions), timeoutMs: cfg.timeoutMs };
  const current = state.readState(dir, sessionId);
  let st = current && current.v === STATE_VERSION ? current : null;
  // The session's scratchpad, shared with the optional mod (lib/hint.js).
  const pad = hints.scratchpad(input.scratchpad_dir);
  const save = (patch) => {
    const next = { v: STATE_VERSION, project, attempts: 0, ...(st || {}), gen, ...patch, ts: now() };
    state.writeState(dir, sessionId, next);
    hints.writeStatus(pad, sessionId, next);
  };

  if (event === 'SessionStart') {
    if (input.agent_type) return null;
    if (!['startup', 'resume', 'fork'].includes(input.source)) return null;
    state.pruneOld(dir);
    const existing = typeof input.session_title === 'string' ? input.session_title.trim() : '';
    if (existing) {
      if (st && existing === st.title) return null; // our own title, nothing to do
      // The host's placeholder, already identified on an earlier prompt: not a user's choice.
      if (st && st.hostTitle && existing === st.hostTitle) return st.stage === 'final' ? output(event, st.title) : null;
      // Our provisional title on a session whose state was pruned: keep naming it.
      if (!st && existing === project) {
        save({ stage: 'provisional', title: project });
        log(`provisional "${project}" (state recovered)`);
        return null;
      }
      save({ stage: 'user', title: existing });
      log('user-titled, leaving alone');
      return null;
    }
    if (st && st.stage === 'user') return null;
    // Resumed with our final title but Claude Code did not pass it back: keep it.
    if (st && st.stage === 'final' && st.title) return output(event, st.title);
    save({ stage: 'provisional', title: project });
    log(project ? `provisional "${project}"` : 'provisional (home folder, no project name)');
    return project ? output(event, project) : null;
  }

  if (event === 'UserPromptSubmit') {
    const command = parseCommand(input.prompt);
    // Claude Code passes the current custom title. One we did not set means the
    // user renamed the session (/rename, claude.ai): hands off from now on.
    const custom = typeof input.session_title === 'string' ? input.session_title.trim() : '';
    // A title that is only the prompt itself came from the host app, so it does
    // not count. Two guards keep a deliberate name safe: only the session's
    // first prompt is compared, and a title that was there before the hook could
    // see it arrive (which may be a `--name`) has to be a cut-off prompt, not
    // merely an equal one.
    const first = Boolean(st && !st.prompted && !st.attempts);
    const echo = custom && !command && (!st || first) ? title.promptEcho(custom, input.prompt) : null;
    const isPlaceholder = echo === 'cut'
      ? !st || st.stage === 'provisional' || (st.stage === 'user' && st.title === custom)
      : echo === 'whole' && first && st.stage === 'provisional';
    if (isPlaceholder) {
      st = { ...(st || {}), stage: 'provisional', title: project, hostTitle: custom, prompted: true };
      save({});
      log('host placeholder title, naming the session anyway');
    } else if (first) {
      st = { ...st, prompted: true };
      save({});
    }
    if (!command && custom && !(st && (custom === st.title || custom === st.hostTitle))) {
      if (!st || st.stage !== 'user' || st.title !== custom) {
        save({ stage: 'user', title: custom });
        log('user-titled mid-session, leaving alone');
      }
      return null;
    }
    if (command) {
      if (command.kind === 'set') {
        const full = title.formatTitle(project, command.topic, { separator: cfg.separator });
        save({ stage: 'user', title: full });
        log(`manual "${full}"`);
        return output(event, full);
      }
      if (command.kind === 'regenerate') {
        // At home there is no project title to fall back to: the title on screen stays,
        // and is remembered as ours so the next prompt does not take it for a rename.
        st = { ...(st || {}), stage: 'provisional', title: project || custom, attempts: 0, lastAttemptTs: 0, reasserts: 0, reasserted: undefined };
        save({});
        // Name it now from what the user has written so far; otherwise the next prompt will.
        const recent = transcript.recentUserText(input.transcript_path);
        if (recent) {
          let raw = null;
          try {
            raw = await generate({ prompt: recent, model: cfg.model, timeoutMs: cfg.timeoutMs, env, system: gen.system, log: (m) => log(`generate: ${m}`) });
          } catch (err) {
            log(`generate threw: ${err && err.message}`);
          }
          const topic = title.sanitizeTopic(raw, { maxWords: cfg.maxWords });
          if (topic) {
            const full = title.formatTitle(project, topic, { separator: cfg.separator });
            save({ stage: 'final', title: full, reasserts: 0 });
            log(`regenerated "${full}"`);
            return output(event, full);
          }
        }
        log('re-armed by /session-name');
        return project ? output(event, project) : null;
      }
      return null; // --remote / --doctor: handled by the command's markdown
    }
    if (st && st.stage === 'final') {
      // VS Code may overwrite the title once with its own auto-title; re-emit
      // the final title on the next few prompts to win that race.
      const done = st.reasserted === true ? REASSERTS : (st.reasserts || 0);
      if (done >= REASSERTS) return null;
      save({ reasserts: done + 1 });
      log(`re-asserted final title (${done + 1}/${REASSERTS})`);
      return output(event, st.title);
    }
    if (st && st.stage !== 'provisional') return null;
    if (!title.isEligiblePrompt(input.prompt)) return null;
    const attempts = (st && st.attempts) || 0;
    if (attempts >= MAX_ATTEMPTS) return null;
    if (st && st.lastAttemptTs && now() - st.lastAttemptTs < RETRY_INTERVAL_MS) return null;
    save({ stage: 'provisional', title: (st && st.title) || project, attempts: attempts + 1, lastAttemptTs: now() });
    // Fast path: the mod may already have asked the model for this very prompt.
    const hint = hints.takeHint(pad, sessionId, hints.promptKey(input.prompt), now());
    let topic = hint && hint.topic ? title.sanitizeTopic(hint.topic, { maxWords: cfg.maxWords }) : null;
    if (topic) log(`topic from the mod in ${hint.spentMs} ms`);
    let fatal = false;
    if (!topic) {
      // Never slower than today: claude -p only gets what the mod left of the budget.
      const timeoutMs = hint ? Math.max(250, cfg.timeoutMs - hint.spentMs) : cfg.timeoutMs;
      let raw = null;
      try {
        raw = await generate({
          prompt: input.prompt, model: cfg.model, timeoutMs, env, system: gen.system,
          log: (m) => log(`generate: ${m}`),
          onFailure: (kind) => { if (kind === 'fatal') fatal = true; },
        });
      } catch (err) {
        log(`generate threw: ${err && err.message}`);
      }
      topic = title.sanitizeTopic(raw, { maxWords: cfg.maxWords });
    }
    if (!topic) {
      if (fatal) {
        // Login, quota or rate limit: it will not fix itself on the next prompt.
        save({ attempts: MAX_ATTEMPTS });
        log('generation refused (auth, quota or rate limit): no more attempts this session');
      } else {
        log(`generation failed (attempt ${attempts + 1})`);
      }
      return null;
    }
    const full = title.formatTitle(project, topic, { separator: cfg.separator });
    save({ stage: 'final', title: full, attempts: attempts + 1, lastAttemptTs: now(), reasserts: 0 });
    log(`final "${full}"`);
    return output(event, full);
  }
  return null;
}

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
    setTimeout(() => resolve(Buffer.concat(chunks).toString('utf8')), 5000).unref();
  });
}

async function main() {
  const event = process.argv[2];
  let input = null;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    input = null;
  }
  let result = null;
  try {
    result = await run(event, input);
  } catch (err) {
    try { state.appendLog(state.stateDir(process.env), `fatal ${event}: ${err && err.stack}`); } catch { /* ignore */ }
  }
  if (result) process.stdout.write(JSON.stringify(result));
  process.exitCode = 0;
}

if (require.main === module) main();

module.exports = { run, isCodexInput, isGrokInput, isHomeDir, STATE_VERSION, MAX_ATTEMPTS, RETRY_INTERVAL_MS, REASSERTS };
