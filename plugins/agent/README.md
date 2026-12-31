# agent

Claude Code plugin for framework-agnostic AI coding agent discipline. Eighteen skills covering research rigor, pre-action safety checks, structured planning, completion verification, external verification of handed-over work, day-to-day execution discipline (git safety, dev-server lifecycle, command obedience, correction-taking, supply-chain checks, CI workflow), communication discipline, and a meta-skill for syncing skill collections.

> The matching enforcement hooks ship separately in the optional `hooks` plugin.

Not frontend-specific, not Svelte-specific. Works with any codebase.

Part of the [ronin-skills](https://github.com/fubits1/ronin-skills) marketplace.

## Skills

| Skill | Purpose |
| --- | --- |
| `research` | Investigation discipline — mandatory research channels (local, docs, online, synthesis), evidence requirements, bullshit gate |
| `before-you-act` | Five-gate self-check: unauthorized action, irreversibility, unverified claims, premature completion, unread output |
| `plan` | Planning and problem-solving — research-first plans, systematic debugging, survival context for long tasks |
| `done` | Final checklist — aim the check at the failure mode (not a proxy), verify in the settled state, browser verification, lint, full validation, flake detection, evidence-based reporting |
| `asshole` | Never dismiss failures as "not my problem" when reporting test/build output |
| `ci` | CI/CD workflow — validating GitHub Actions, Playwright in CI, CI-script entry points, full-log reading on failure |
| `dev-server` | Background-process lifecycle — never start the user's server, kill cleanups, port safety |
| `discipline` | Communication and scope discipline — interaction rules, rejection handling, scope-stays-fixed |
| `git` | Git safety — `git mv` for renames, no `stash`, no destructive resets, no deletion of dirty files |
| `no-bash` | Use fff MCP / Grep / Read / Glob instead of Bash for file search/read (enforced by the `no-bash.mjs` hook in the optional `hooks` plugin) |
| `obey` | Run user-given commands verbatim — no decomposition, no "equivalent" substitutions |
| `do-your-job` | When the user corrects you, hands a diagnosis, or gives a decide/act directive, carry it out first — no re-explaining, no cleverer substitute, no bouncing the finished verdict back; stop after repeated failed fixes |
| `pnpm` | Always pnpm (never npm/npx), socket checks before install, official migration CLIs |
| `socket` | Supply-chain checks via Socket.dev — score evaluation before installing, project scans |
| `tea` | "Coffee or tea? YES." — triggers when Claude offers an X-or-Y choice instead of just doing the work |
| `update-skills` | Reconcile two skill collections — backport from a source dir into a marketplace, with proprietary-reference scrubbing |
| `heartbeat` | Supervision monitor built from the user's goals, plus skill-scoped hooks that block ending a turn while the monitor is quiet and guard monitor expiry |
| `verify-externally` | Prove a check works by watching it fail on a scratch copy, then send cold readers (one on a different model) over work someone else must act on |

## Hooks

The enforcement hooks that back these skills (no-bash, no-absolute-paths, force-plan-mode, auto-formatter, no-honest, no-idle-wait, and a SessionStart `discipline` directive) ship separately in the **`hooks`** plugin, so enforcement is opt-in. Install it with `/plugin install hooks@ronin-skills`. See [plugins/hooks/README.md](../hooks/README.md).

## Prerequisites

The `superpowers` plugin must be installed. `plan` references `superpowers:systematic-debugging` for complex bug investigations; `verify-externally` references `superpowers:verification-before-completion` and `superpowers:test-driven-development`.

## Installation

```
/plugin install agent --marketplace fubits1/ronin-skills
```

On Claude Code v2.1.275 or later this adds the marketplace if needed. For the full setup, see the [ronin-skills marketplace README](https://github.com/fubits1/ronin-skills).
