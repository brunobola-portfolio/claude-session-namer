/**
 * session-namer fast mode: an optional Claude Code mod (2.1.287 and later).
 *
 * The command hook (hooks/namer.js) stays the only thing that sets the title.
 * This module only makes it faster and visible:
 *
 *  1. On `prompt.submit`, before the hook runs, it asks the model for the topic
 *     through the session's own client (well under a second, against 2-6 s
 *     for the hook's `claude -p`) and leaves the answer in the session
 *     scratchpad. The hook takes it when it is for the same prompt.
 *  2. After the hook has run, it shows a one-line toast with the new name.
 *
 * Hosts without mods ignore this file and keep the hook-only behaviour. Every
 * error is swallowed: the hook path never depends on this module.
 *
 * File names, promptKey() and wrap() mirror lib/hint.js and lib/generate.js;
 * test/accelerator.test.js keeps the copies in step.
 */
import type { Register } from 'claude-code'

const HINT_FILE = 'session-namer-hint.json'
const STATUS_FILE = 'session-namer-status.json'
const HINT_VERSION = 1
const KEY_CHARS = 200
const PROMPT_HEAD = 1500
const PROMPT_TAIL = 300
const PROMPT_MIN_CHARS = 12
const PROMPT_MIN_UNSPACED = 6
const UNSPACED_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const MAX_ATTEMPTS = 3
const RETRY_INTERVAL_MS = 60000
/** The mod's model call never takes longer than this, nor a quarter of timeout_ms; the hook gets the rest. */
const MODEL_TIMEOUT_MS = 3000
const ACK_WORDS = ['ok', 'okay', 'k', 'yes', 'no', 'sim', 'não', 'nao', 'continue', 'continua', 'go', 'hi', 'hello', 'olá', 'ola', 'thanks', 'thank you', 'obrigado', 'obrigada', 'done', 'feito', 'next', 'próximo', 'proximo', 'y', 'n', 'sure', 'claro', 'segue', 'avança', 'avanca', 'prossegue', 'vai']
const FILLER_WORDS = ['por', 'favor', 'please', 'pls', 'pf', 'e', 'and', 'then', 'depois', 'agora', 'now']

type Status = {
  v: number
  sessionId: string
  stage: 'provisional' | 'final' | 'user'
  title: string
  attempts: number
  lastAttemptTs: number
  gen: { model: string; system: string; timeoutMs?: number } | null
}

const promptKey = (text: string): string => {
  const norm = String(text ?? '').replace(/\s+/g, ' ').trim()
  return `${norm.length}:${[...norm].slice(0, KEY_CHARS).join('')}`
}

const wrap = (prompt: string): string => {
  const s = String(prompt || '')
  const cut = s.length <= PROMPT_HEAD + PROMPT_TAIL ? s : `${s.slice(0, PROMPT_HEAD)}\n…\n${s.slice(-PROMPT_TAIL)}`
  return `<user_message>\n${cut.replace(/<\s*\/?\s*user_message\s*>/gi, '[user_message]')}\n</user_message>`
}

const parseStatus = (raw: string, sessionId: string): Status | null => {
  try {
    const s = JSON.parse(raw)
    return s && s.v === HINT_VERSION && s.sessionId === sessionId ? (s as Status) : null
  } catch {
    return null
  }
}

/** Same rules as isEligiblePrompt() in lib/title.js, so the mod never asks for a prompt the hook would skip. */
const worthAsking = (text: string): boolean => {
  if (typeof text !== 'string') return false
  const s = text.trim()
  const min = UNSPACED_RE.test(s) ? PROMPT_MIN_UNSPACED : PROMPT_MIN_CHARS
  if (s.length < min) return false
  if (/^[/!#]/.test(s)) return false
  const stripped = s.replace(/@\S+/g, '').replace(/\[Pasted text[^\]]{0,200}\]/gi, '').trim()
  if (stripped.length < min) return false
  const norm = s.toLowerCase().replace(/[\s.,!?;:]+$/u, '').replace(/^[\s.,!?;:]+/u, '')
  if (ACK_WORDS.includes(norm)) return false
  const tokens = norm.split(/[\s,]+/).filter(Boolean)
  if (tokens.length <= 4 && tokens.every((t) => ACK_WORDS.includes(t) || FILLER_WORDS.includes(t))) return false
  return true
}

export const register: Register = (on) => {
  on('prompt.submit', async ($, e, next) => {
    let pad = ''
    let sessionId = ''
    let before: Status | null = null
    try {
      const info = await $.session.info()
      pad = info.scratchpadDir || ''
      sessionId = await $.session.id()
      if (pad && sessionId) {
        if (await $.fs.exists(`${pad}/${STATUS_FILE}`)) before = parseStatus(await $.fs.read(`${pad}/${STATUS_FILE}`), sessionId)
        const now = await $.clock.now()
        const needsName = before !== null && before.stage === 'provisional' && before.gen !== null
          && (before.attempts || 0) < MAX_ATTEMPTS
          && !(before.lastAttemptTs && now - before.lastAttemptTs < RETRY_INTERVAL_MS)
        if (needsName && !e.command && !e.isMeta && worthAsking(e.text)) {
          const gen = before!.gen!
          const startedAt = now
          let topic: string | null = null
          try {
            const r = await $.model.complete({
              model: gen.model, system: gen.system, prompt: wrap(e.text),
              maxTokens: 60, effort: 'low', timeoutMs: Math.min(MODEL_TIMEOUT_MS, Math.floor((gen.timeoutMs || 20000) / 4)),
            })
            if (r.isAnswered && r.text.trim()) topic = r.text.trim().slice(0, 400)
          } catch {
            topic = null
          }
          const endedAt = await $.clock.now()
          await $.fs.write(`${pad}/${HINT_FILE}`, JSON.stringify({
            v: HINT_VERSION, sessionId, promptKey: promptKey(e.text), topic, startedAt, endedAt,
          }))
        }
      }
    } catch {
      // Fast mode is a bonus: on any error the hook names the session as before.
    }

    const result = await next(e)

    try {
      if (pad && sessionId && (await $.fs.exists(`${pad}/${STATUS_FILE}`))) {
        const after = parseStatus(await $.fs.read(`${pad}/${STATUS_FILE}`), sessionId)
        const changed = after !== null && after.title !== '' && after.title !== (before ? before.title : '')
        if (changed && after!.stage === 'final') $.ui.toast(`Named · ${after!.title}`)
        else if (changed && after!.stage === 'user' && /^\/(?:session-namer:)?session-name\b/i.test(String(e.text || '').trim())) {
          $.ui.toast(`Renamed · ${after!.title}`)
        }
      }
    } catch {
      // No toast is better than a broken prompt.
    }
    return result
  })
}
