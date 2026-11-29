'use strict';
/**
 * Hand-off from the optional Claude Code mod (hooks/accelerator.ts) to the
 * command hook. The mod asks the model through the session's own client on
 * `prompt.submit`, before the hook runs, and leaves the answer here:
 *
 *   <state>/hints/<session>.json
 *   { v, sessionId, promptKey, topic: string|null, startedAt, endedAt }
 *
 * The hook takes the hint only when it is for the same session and the same
 * prompt and is fresh; it always deletes the file. The topic is still
 * sanitised by the hook. Every function swallows I/O errors.
 *
 * promptKey() is duplicated in hooks/accelerator.ts; test/accelerator.test.js
 * pins the two to the same answer.
 */
const fs = require('node:fs');
const path = require('node:path');

const HINT_VERSION = 1;
const HINT_MAX_AGE_MS = 60_000;
const HINT_MAX_BYTES = 4096;
const KEY_CHARS = 200;
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** Identifies a prompt: its length and first 200 characters, whitespace collapsed. */
function promptKey(text) {
  const norm = String(text ?? '').replace(/\s+/g, ' ').trim();
  return `${norm.length}:${[...norm].slice(0, KEY_CHARS).join('')}`;
}

const hintFile = (dir, sessionId) => (SAFE_ID.test(String(sessionId)) ? path.join(dir, 'hints', `${sessionId}.json`) : null);

/**
 * Read and delete the session's hint.
 * @returns {{topic: string|null, spentMs: number}|null} null when there is no
 *   usable hint for this prompt; `topic` null when the mod tried and failed.
 */
function takeHint(dir, sessionId, key, now) {
  const file = hintFile(dir, sessionId);
  if (!file) return null;
  let raw = null;
  try {
    if (fs.statSync(file).size <= HINT_MAX_BYTES) raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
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

module.exports = { promptKey, takeHint, hintFile, HINT_VERSION, HINT_MAX_AGE_MS, HINT_MAX_BYTES };
