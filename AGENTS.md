# AGENTS.md

Guidance for AI agents working **on this repository**. The binding behavioral rules already live in the `agent:discipline` skill and the `agent:before-you-act` five gates (`plugins/agent/skills/discipline/SKILL.md`, `plugins/agent/skills/before-you-act/SKILL.md`) — read them; they apply here in full. This file adds only what is specific to *this* repo, where generic discipline kept failing.

## What this repo is

`ronin-skills` is a marketplace of **discipline skills for AI coding agents**. The product *is* agent discipline.

## Prime directive: ground every change in the documented purpose

Before editing any skill, read its `SKILL.md` and every file in its `references/`. **A change is valid only if you can cite the line of documented purpose it serves.** If you can't, don't make it.

## The trap this repo exists to teach (do not fall in it)

1. **A scanner / linter / automated-review finding is NOT the task.** `agent:discipline` already says: *"A linter/typechecker complaint is not a license to rewrite working code… The check is not the task."* An **automated review flagging a skill is the same category.** Acknowledge it, decide against the *documented purpose*, do the narrowest correct thing — often nothing. **Never auto-comply with a scanner**, and never re-add text the user reverted just because a tool re-flags it (`agent:discipline`: *"When the user rejects an edit: STOP"*).

2. **Review must challenge the frame, not perform a ritual.** Before "fixing" anything, challenge it against the docs (grill it): *does the documented purpose even want this changed?* Verifying that a fix works, or that it doesn't regress, is **not** verifying that the fix should exist. A fan-out of agents that all assume the wrong frame is motion, not review.

3. **Lean: net-smaller or net-neutral.** `agent:discipline` says a revise pass *"defaults net-smaller or net-neutral"*. If a change grows a skill, show the net line delta and justify it against the documented purpose.

## Validate

From the repo root:

```sh
claude plugin validate --strict .
claude plugin validate --strict plugins/agent
```

## Changes & releases

- Conventional Commits, scope `agent`. See `RELEASING.md`.
- **No version bump unbidden** — the release script owns versioning. **No commits / push / PRs unless explicitly asked.**
- When you remove content, your next message names what and why. Cite commit hashes, never tool/model names (`agent:discipline`).
