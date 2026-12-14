# Launch channels: drafts for 1.5.1

Drafts only. The maintainer posts each one from his own account. Post in this
order, one channel a day, and answer comments the same day.

## Status (14 December 2026)

| Channel | Status |
| :-- | :-- |
| GitHub Discussions welcome post | Posted and pinned: [#32](https://github.com/brunobola-portfolio/claude-session-namer/discussions/32) |
| anthropics/claude-code#15762 | Commented: [comment](https://github.com/anthropics/claude-code/issues/15762#issuecomment-7441360724) |
| X and LinkedIn | Posted |
| r/ClaudeCode | Standalone post removed by AutoModerator (account age or karma below the minimum). Shared in the [weekly showcase thread](https://www.reddit.com/r/ClaudeCode/comments/1yf0ytf/comment/19u338t90ixfm/) instead. Repost section 3 once the account meets the minimum. |
| r/ClaudeAI | Not yet: showcase posts need more than 100 karma (rule 7). Post a few days after r/ClaudeCode. |
| Anthropic plugin directory | Not possible for now: command hooks, mods and `bin/` files are accepted only from verified organizations. |
| Show HN | Not yet. |

Links used below:

- Site: https://brunobola-portfolio.github.io/claude-session-namer/
- Repository: https://github.com/brunobola-portfolio/claude-session-namer
- Demo GIF: `docs/assets/demo.gif`, image: `docs/launch/launch-card.png`

## 1. Anthropic plugin directory (claude.ai/directory/manage)

On hold. The validator refuses this plugin for an unverified organization:
command hooks, mods and files in `bin/` are accepted only from verified
organizations. The fields below are ready if that changes.

| Field | Value |
| :-- | :-- |
| Name | session-namer |
| Short description | Project-first titles for every Claude Code session, written from your first prompt in your language. |
| Long description | session-namer names each Claude Code session `<project> - <topic>`, for example `webapp - Safari login redirect loop`. The project comes from the git repository and the topic from your first real prompt, in the language you wrote it. With fast mode (Claude Code 2.1.287+) the title is there in about a second, with a toast to confirm it. The title stays put in the terminal, the session picker, VS Code and Remote Control, and a name you set with `/rename` is never replaced. `/session-name` renames, regenerates the topic or runs diagnostics. MIT, no dependencies, no telemetry. |
| Category | Productivity (or Developer tools) |
| Marketplace | `brunobola-portfolio/claude-session-namer` |
| Install | `/plugin marketplace add brunobola-portfolio/claude-session-namer` then `/plugin install session-namer@claude-session-namer` |
| Homepage | the site URL above |
| Source | the repository URL above |
| License | MIT |
| Icon | `docs/assets/icon.svg` (export a 512 px PNG if the form needs one) |
| Screenshot | `docs/launch/launch-card.png`, and the GIF if the form takes video or GIF |
| Permissions it needs | Hooks only (SessionStart, UserPromptSubmit). One headless `claude -p` call per session with no tools; no network access of its own. |

## 2. Comment on anthropics/claude-code#15762 ("Smart Session Rename")

Two workarounds are already linked there (dynamic-rename, a claude-mods
mod). Comment only if the comment adds something they do not cover:
project-first titles, stability in Remote Control and the VS Code sidebar,
and 13 other agents. Do not ask for upvotes.

> Another workaround, for anyone who wants the project in the name: session-namer
> titles each session `<project> - <topic>` (for example `api - Invoice export
> test failures`), from the first real prompt and in its language. Messages like
> `ok` or `continue` are skipped, a `/rename` is never overwritten, and the title
> does not drift in Remote Control or the VS Code sidebar. With Claude Code
> 2.1.287+ it names the session in about a second.
>
> ```
> /plugin marketplace add brunobola-portfolio/claude-session-namer
> /plugin install session-namer@claude-session-namer
> ```
>
> MIT, no dependencies: https://github.com/brunobola-portfolio/claude-session-namer
> (I maintain it.)

## 3. Reddit: r/ClaudeCode, then r/ClaudeAI

Both subreddits filter posts from accounts below a minimum age or karma
(r/ClaudeAI: more than 100 karma for showcase posts). Until the account meets
it, share the short version in the r/ClaudeCode weekly showcase thread, once.

Rules on the day: r/ClaudeCode rule 5 and r/ClaudeAI rule 7 ask what you built,
how Claude Code was used and what you learned, and that the project is free.
Use the "Built with Claude" flair, post as Images & Video with the GIF, and
paste the text below as the body. Post to r/ClaudeAI a few days later, never
the same day.

**Title:** I made Claude Code name each session after its project and goal, in about a second

> I run several Claude Code sessions across a few repos, and the session picker kept showing things like "Fix failing tests" twice, with no way to tell which repo each one belonged to. So I built session-namer, a free, open-source plugin (MIT).
>
> **What it does**
>
> - Titles every session `<project> - <topic>`, e.g. `webapp - Safari login redirect loop`. The project comes from the git repo, the topic from your first real prompt, in the language you wrote it.
> - With Claude Code 2.1.287+ the title appears in about a second, with a small "Named" toast.
> - Skips `ok`, `continue` and slash commands, and never replaces a name you set with `/rename`.
> - The same title shows in the terminal, `claude --resume`, VS Code and Remote Control on your phone.
> - One Haiku call per session through your existing login (about USD 0.004). No API key, no telemetry, zero dependencies.
>
> **How I built it with Claude Code**
>
> I wrote a short design spec first, plus three rules: never overwrite a title the user chose, every hook exits 0, no runtime dependencies. Claude Code wrote most of the code and the tests (about 400, run on Windows, macOS and Linux in CI) from that spec, one pull request at a time, and I reviewed each one before merging.
>
> **What I learned**
>
> - The first prompt is often just "ok" or "continue". Naming from it blindly gives useless titles, so it waits for a real one.
> - A hook that fails gets in the way of your session. Every hook exits 0 and logs the reason instead, which makes it safe to leave on.
> - The prompt is treated as data: truncated, wrapped in delimiters, and the model is told not to follow it, so a prompt can't steer the title call.
>
> Install inside Claude Code:
>
> ```
> /plugin marketplace add brunobola-portfolio/claude-session-namer
> /plugin install session-namer@claude-session-namer
> ```
>
> It also works in 13 other agents (Codex, Copilot CLI, Gemini CLI, OpenCode and more) via `npx -y session-namer@1.5.1 install --detect`.
>
> Repo: https://github.com/brunobola-portfolio/claude-session-namer
>
> Feedback welcome, especially title styles that don't work for you.

## 4. Show HN (after the GIF is on the README)

**Title:** Show HN: session-namer – project-first titles for AI coding sessions

**URL:** the repository URL.

**First comment (post it yourself right after submitting):**

> I kept losing track of which coding-agent session was which: Claude Code's
> own titles summarise the first prompt with no project in them, Remote Control
> retitles as you type, and every other agent does its own thing.
>
> session-namer titles a session `<project> - <topic>` once, from the first real
> prompt, and then leaves it alone. In Claude Code it is a plugin (hooks plus one
> slash command); with Claude Code 2.1.287+ it asks the model through the session
> you are already in, so naming takes about a second instead of 2 to 6. For 13
> other agents an installer wires up each agent's own mechanism (session title
> API, or the terminal tab where there is none).
>
> Constraints I held to: zero runtime dependencies, every hook exits 0 so a
> failure never blocks a prompt, the prompt is wrapped so instructions inside it
> are summarised rather than followed, and a name the user chose is never
> overwritten. Published to npm from CI with provenance.
>
> Happy to answer questions about the hook design or the per-agent quirks.

## 5. Welcome post for GitHub Discussions (Announcements, pinned)

**Title:** Welcome: questions, ideas and title styles

> This is the place for questions about setup, ideas for new agents or
> features, and title styles you want to share.
>
> - Something broken? Please open an issue with the output of
>   `/session-name --doctor` (or `npx -y session-namer@1.5.1 status`).
> - Have a `title_instructions` style you like? Post it in Show and tell with
>   two or three titles it produced.
> - Security problem? Report it privately through the Security tab.
