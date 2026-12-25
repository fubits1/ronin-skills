# ronin-skills

Claude Code plugin marketplace for framework-agnostic AI coding agent discipline. Standalone, usable in most projects.

> **Why "ronin"?** The natural name `agent-skills` is reserved by Anthropic for official marketplaces from the `anthropics` GitHub organization. **[Rōnin](https://en.wikipedia.org/wiki/R%C5%8Dnin)** — a masterless samurai of feudal Japan, skilled, code-bound, self-directed — fits the spirit: a disciplined agent that arrives in any project, brings its own skills + ethics, and works without a fixed master.
>
> Extracted from [fubits1/svelte-skills](https://github.com/fubits1/svelte-skills) v0.3.1.
>
> Biased towards:
>
> - fff instead of grep/bash/cat/find/head/tail/awk/wc
> - jq for JSON parsing/shaping
> - Socket.dev for supply-chain checks
> - pnpm

## Plugins

| Plugin | Contents | What it does |
| --- | --- | --- |
| [agent](plugins/agent/) | 17 skills | Research, planning, self-checks, completion verification, git/CI workflow, package-manager and security rules. Skills/guidance only, no global side effects. Requires the `superpowers` plugin. |

> [!WARNING]
> **Deprecated:** the `hooks` plugin is discontinued. From v0.12.0 on, this marketplace ships only `agent`, whose skills work without it. If you installed `hooks`, uninstall it:
>
> ```
> /plugin uninstall hooks@ronin-skills
> ```

## Installation

### 1. Add the marketplace

```
/plugin marketplace add fubits1/ronin-skills
```

For local development/testing:

```
/plugin marketplace add /path/to/ronin-skills
```

### 2. Install prerequisites

**Superpowers plugin** (required by `agent`):

```
/plugin install superpowers
```

### 3. Install the plugin

```
/plugin install agent
```

### Other agents (Codex, Cursor, and more)

The skills are [Agent Skills](https://agentskills.io) (`SKILL.md` folders), so the [`skills`](https://github.com/vercel-labs/skills) CLI installs them into any supported agent:

```sh
npx skills add fubits1/ronin-skills
```

The skills refer to each other by their plugin names (`agent:before-you-act`), which other agents have to resolve to the bare skill names.

## Updating

To get the latest version:

```
/plugin marketplace update ronin-skills
/reload-plugins
```

This re-fetches the catalog and updates **all installed plugins** from this marketplace to the latest release. Run `/reload-plugins` afterward to apply changes without a restart.

To update automatically at startup instead, enable auto-update once: open `/plugin`, go to the **Marketplaces** tab, select `ronin-skills`, and choose **Enable auto-update** (off by default for third-party marketplaces). Claude Code then prompts you to run `/reload-plugins` whenever it pulls a new version.

## Skill behavior

Skills in this marketplace have auto-invocation triggers defined in their descriptions. Claude Code may invoke them automatically when it detects relevant context (e.g. starting research, declaring a task done, running git commands). You can also invoke any skill manually via `/skill-name` or its fully qualified form `/agent:skill-name`. To disable auto-invocation for a specific skill, add `disable-model-invocation: true` to that skill's SKILL.md frontmatter.

## Using these skills in OpenCode

These skills install as a **Claude Code plugin**, so they land in `~/.claude/plugins/cache/ronin-skills/agent/<version>/skills/`. That path is **not** one of [OpenCode's skill-discovery roots](https://opencode.ai/docs/skills/) (`~/.config/opencode/skills/`, `~/.claude/skills/`, `~/.agents/skills/`, plus project-local equivalents) — so OpenCode does not see them by default. Expose the cache directory explicitly:

OpenCode's config supports a `skills.paths` array (*"Additional paths to skill folders"*), scanned recursively for `**/SKILL.md`. Point it at this plugin's skills directory in `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "skills": {
    "paths": ["~/.claude/plugins/cache/ronin-skills/agent/<version>/skills"]
  }
}
```

Pure config, no filesystem changes. The cache path is version-pinned, so bump `<version>` after `/plugin marketplace update ronin-skills`. `~/`-prefixed and project-relative paths are accepted too. The key is schema-valid (present in [`opencode.ai/config.json`](https://opencode.ai/config.json) under `skills.paths`) and implemented in the loader ([`skill/index.ts`](https://github.com/sst/opencode/blob/dev/packages/opencode/src/skill/index.ts)) even though the prose [config docs](https://opencode.ai/docs/config/) don't list it yet (feature request [#14370](https://github.com/sst/opencode/issues/14370), closed).

This loads the skills **in addition** to anything in `~/.claude/skills/`. On a duplicate name OpenCode keeps the last one scanned, so a ronin skill shadows a same-named personal one (e.g. `ci`).

## Namespace and how it relates to other marketplaces

Claude Code's plugin namespaces are **global** — `agent:research` resolves to whichever installed plugin is named `agent`, regardless of which marketplace provided it. This marketplace ships the canonical `agent` plugin.

If you also install [fubits1/svelte-skills](https://github.com/fubits1/svelte-skills), its `frontend:*` and `svelte-5:*` skills reference `agent:research`, `agent:done`, `agent:before-you-act`, etc. — those references resolve against `agent@ronin-skills` installed here. No additional configuration needed.

If you don't install svelte-skills, the `agent` plugin still works fully — every `agent:` cross-reference in its skills is intra-plugin (e.g. `agent:plan` references `agent:research`); the few `frontend:` pointers (`frontend:playwright` in `done`, `frontend:editing` in `plan` and `update-skills`) are soft and simply don't resolve without svelte-skills, and `superpowers:` references need the required `superpowers` plugin.

## Context budget

Claude Code budgets the skill listing at 1% of the model's context window; each entry's combined `description` + `when_to_use` text is capped at 1,536 chars (`skillListingMaxDescChars`). When the listing overflows, the least-invoked skills lose their descriptions first. This marketplace adds ~17 skill descriptions on top of whatever else is installed.

Run `/context` or `/doctor` to check the listing's size. Raise the budget with the `skillListingBudgetFraction` setting or `SLASH_COMMAND_TOOL_CHAR_BUDGET=<chars>`.

Source: [Claude Code skills docs](https://code.claude.com/docs/en/skills)

## Complementary resources

- [fubits1/svelte-skills](https://github.com/fubits1/svelte-skills) — frontend + Svelte 5 + Svelte 5 migration plugins. Soft-depends on `agent@ronin-skills`.
- [spences10/claude-code-toolkit](https://github.com/spences10/claude-code-toolkit) — domain-split alternative (mcp / analytics / workflow / devops / dev-practices / dev-environment / secrets plugins).
- [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman) — ultra-compressed communication mode for terser agent output.

## Skill development / Ops

- use [agent:update-skills](plugins/agent/skills/update-skills/) to backport skills between a local dir and this marketplace.

## Releases

Browse release history at [Releases](https://github.com/fubits1/ronin-skills/releases). Maintainer release process: see [RELEASING.md](RELEASING.md).

## License

MIT
