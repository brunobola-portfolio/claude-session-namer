'use strict';
/**
 * The user's recent messages from a Claude Code transcript (JSONL), for
 * `/session-name --regenerate`. Bounded on every axis: only the last 1 MB is
 * read, at most 6 messages and 1,800 characters are returned. Tool results,
 * meta rows, task notifications, compact summaries, slash commands and short
 * acknowledgements are skipped. Never throws.
 */
const fs = require('node:fs');
const { isEligiblePrompt } = require('./title');

const DEFAULTS = Object.freeze({ maxBytes: 1024 * 1024, maxMessages: 6, maxChars: 1800 });
// Blocks the app adds around or instead of what the user typed.
const WRAPPER_RE = /<(system-reminder|command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|task-notification|bash-input|bash-stdout|bash-stderr)>[\s\S]*?<\/\1>/g;

function tail(file, maxBytes) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    let text = buf.toString('utf8');
    // Started mid-file: the first line is a fragment.
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
    return text;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

/** What the person typed in one transcript row, or null for anything else. */
function typedText(row) {
  if (!row || row.type !== 'user' || row.isMeta || row.isCompactSummary || row.origin || row.toolUseResult) return null;
  const content = row.message && row.message.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    if (content.some((b) => b && b.type === 'tool_result')) return null;
    text = content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  }
  text = text.replace(WRAPPER_RE, ' ').trim();
  // A whole message that is one unknown tag block is host plumbing, not typing.
  if (!text || /^<([a-z][\w-]*)\b[^>]*>[\s\S]*<\/\1>$/i.test(text) || !isEligiblePrompt(text)) return null;
  return text;
}

/**
 * @param {string} file transcript_path from the hook input
 * @returns {string|null} recent messages, oldest first, separated by blank lines
 */
function recentUserText(file, opts = {}) {
  const { maxBytes, maxMessages, maxChars } = { ...DEFAULTS, ...opts };
  if (typeof file !== 'string' || !file) return null;
  const text = tail(file, maxBytes);
  if (!text) return null;
  const picked = [];
  let used = 0;
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0 && picked.length < maxMessages && used < maxChars; i -= 1) {
    const line = lines[i].trim();
    if (!line) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const typed = typedText(row);
    if (!typed) continue;
    const piece = typed.slice(0, maxChars - used);
    picked.unshift(piece);
    used += piece.length;
  }
  return picked.length ? picked.join('\n\n') : null;
}

module.exports = { recentUserText, typedText };
