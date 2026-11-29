'use strict';
/**
 * Hand-off between the command hook and the optional Claude Code mod
 * (hooks/accelerator.ts), through two small files in the session's scratchpad
 * (`scratchpad_dir` in the hook input, `$.session.info().scratchpadDir` in the
 * mod). The scratchpad belongs to one session, so nothing is shared across
 * sessions.
 *
 *   session-namer-status.json  written by the hook on every state change:
 *     { v, sessionId, stage, title, attempts, lastAttemptTs, gen: { model, system } }
 *     The mod reads it to decide whether to precompute and what to ask.
 *
 *   session-namer-hint.json    written by the mod on `prompt.submit`, before the hook:
 *     { v, sessionId, promptKey, topic: string|null, startedAt, endedAt }
 *     The hook takes it only for the same session and prompt, under 60 s old,
 *     still sanitises the topic, and always deletes the file.
 *
 * promptKey() and the file names are duplicated in hooks/accelerator.ts;
 * test/accelerator.test.js pins the two copies together. Never throws.
 */
const fs = require('node:fs');
const path = require('node:path');

const HINT_VERSION = 1;
const HINT_MAX_AGE_MS = 60_000;
const HINT_MAX_BYTES = 4096;
const KEY_CHARS = 200;
const HINT_FILE = 'session-namer-hint.json';
const STATUS_FILE = 'session-namer-status.json';

/** Identifies a prompt: its length and first 200 characters, whitespace collapsed. */
function promptKey(text) {
  const norm = String(text ?? '').replace(/\s+/g, ' ').trim();
  return `${norm.length}:${[...norm].slice(0, KEY_CHARS).join('')}`;
}

/** The scratchpad path from the hook input when it is an existing absolute folder, else null. */
function scratchpad(dir) {
  if (typeof dir !== 'string' || !dir || !path.isAbsolute(dir)) return null;
  try {
    return fs.statSync(dir).isDirectory() ? dir : null;
  } catch {
    return null;
  }
}

/**
 * Read and delete the hint in this scratchpad.
 * @returns {{topic: string|null, spentMs: number}|null} null when there is no
 *   usable hint for this prompt; `topic` null when the mod tried and failed.
 */
function takeHint(pad, sessionId, key, now) {
  if (!pad) return null;
  const file = path.join(pad, HINT_FILE);
  let raw = null;
  let fd;
  try {
    // One handle for the size check and the read: no window between them.
    fd = fs.openSync(file, 'r');
    if (fs.fstatSync(fd).size <= HINT_MAX_BYTES) raw = fs.readFileSync(fd, 'utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
  try { fs.unlinkSync(file); } catch { /* already gone */ }
  let h;
  try { h = JSON.parse(raw); } catch { return null; }
  if (!h || typeof h !== 'object' || h.v !== HINT_VERSION) return null;
  if (h.sessionId !== sessionId || h.promptKey !== key) return null;
  const { startedAt, endedAt } = h;
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt < startedAt) return null;
  const age = now - endedAt;
  if (age > HINT_MAX_AGE_MS || age < -5000) return null;
  const topic = typeof h.topic === 'string' && h.topic.trim() ? h.topic : null;
  return { topic, spentMs: Math.min(endedAt - startedAt, HINT_MAX_AGE_MS) };
}

/** Mirror the session state for the mod. Owner-only, replaced atomically. */
function writeStatus(pad, sessionId, st) {
  if (!pad || !st) return false;
  const file = path.join(pad, STATUS_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  const body = {
    v: HINT_VERSION, sessionId, stage: st.stage, title: st.title ?? '',
    attempts: st.attempts || 0, lastAttemptTs: st.lastAttemptTs || 0, gen: st.gen || null,
  };
  try {
    try { fs.unlinkSync(tmp); } catch { /* none */ }
    fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    return false;
  }
}

module.exports = {
  promptKey, scratchpad, takeHint, writeStatus,
  HINT_VERSION, HINT_MAX_AGE_MS, HINT_MAX_BYTES, HINT_FILE, STATUS_FILE,
};
