---
name: heartbeat
description: Arms a supervision monitor built from the user's task goals, plus a Stop hook that blocks ending a turn while the monitor is quiet. Use when asked for a heartbeat, a watchdog on Claude itself, or a monitor kept armed on a long task, or /heartbeat.
hooks:
  PreToolUse:
    - matcher: "*"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/heartbeat/scripts/pretool-hook.mjs"'
  Stop:
    - hooks:
        - type: command
          command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/heartbeat/scripts/stop-hook.mjs"'
---

# Heartbeat

Both hooks register when this skill is invoked and stay until the session ends or `/clear`. They enforce the heartbeat while `.claude/worktrees/heartbeat/goals.json` has `"active": true`.

Only one active heartbeat session may use this checkout at a time. The monitor and Stop hook share one state directory. Finish the current session before starting another here.

The state directory is `.claude/worktrees/heartbeat/` under the project root. The hooks take the project root from `CLAUDE_PROJECT_DIR`. The monitor takes it from `CLAUDE_PROJECT_DIR` when set and otherwise from its working directory.

## Start

1. Collect the trigger fields from the user's prompt:

   ```text
   /heartbeat
   goals: <goals in the user's own words>
   monitors: <description and exact command for each Monitor call, plus name, matcher, argv and cwd for process checks if needed>
   codex: <path to codex-companion.mjs>
   printFiles: <file paths and optional sections>
   checks: <task-specific read-only command argv arrays>
   ```

   Write `.claude/worktrees/heartbeat/goals.json` from the user's own words. Quote, don't paraphrase:

   ```json
   {
     "active": true,
     "intervalMinutes": 10,
     "goals": ["<goal or deadline in the user's own words>"],
     "monitorTimeoutMs": 1800000,
     "monitors": [{ "description": "<what this monitor watches>", "command": "<exact Monitor command>" }],
     "codex": "<path to codex-companion.mjs>",
     "printFiles": [
       { "path": "<file path>", "sections": ["<level-two heading title>"] }
     ],
     "checks": [["<read-only executable>", "<argument>"]]
   }
   ```

   - `goals`: the user's goals and deadlines, verbatim.
   - Record the description and exact shell command for each Monitor call in `monitors`. Entries with `name`, `matcher`, `argv` and `cwd` still support process checks and restarts.
   - `intervalMinutes`: a positive number in minutes within the Node timer range. Omitted or invalid values use ten minutes. The monitor reads it on each tick and schedules the next tick after the current one finishes.
   - Set the optional `minCpuPercent` to a number and `minWorkingCodexJobs` to an integer. If either measurement falls below its minimum, Stop blocks once and directs the agent to start the next open task. CPU load is the one-minute load average divided by the logical CPU count, expressed as a percentage. An unavailable measurement produces a stderr diagnostic and leaves the other checks in effect.
   - `printFiles`: files or `##` sections to print verbatim every tick. Leave out `sections` to print the whole file.
   - `checks`: read-only commands. Each is an argv array, run without a shell, and its output is printed every tick.
2. Arm `node '${CLAUDE_SKILL_DIR}/scripts/monitor.mjs'` and every other configured command in one batch of Monitor calls, started from the project root. Commands run through the Bash or Monitor tool do not receive `CLAUDE_PROJECT_DIR`, so the monitor falls back to its working directory. Set each `timeout_ms` to `monitorTimeoutMs`. It defaults to 1800000 and accepts whole milliseconds from 1 through 1800000.
3. Read its first tick. Verify `HEARTBEAT`, the configured goals, and the Codex status or diagnostic. Preserve the user's task prompt beside `goals.json` as `task-prompt.md` for recovery after compaction.

## Rules while active

- Codex does the work and has no job cap. Only Claude subagents are capped at three. Start Codex jobs whenever the tick reports `CODEX RUNNING 0`.
- The monitor counts a companion job as working when its log changed within one interval. It reports older logs as STALLED through three intervals and as DEAD after that. An unreadable log makes the working count unknown. These checks leave companion state intact.
- The agent only orchestrates the work.
- Every brief states the exact command and working directory, names `AGENTS.md`, and forbids printing environment variables.
- Keep every listed monitor running at all times. Never stop one on your own judgment. Re-arm any monitor reported as `DOWN` in the same turn using its recorded `argv` in its `cwd`, preserving argument boundaries. For `PROBE FAILED`, report the monitor state as unknown and repair or retry the probe before considering a restart.
- For `CODEX STATUS UNAVAILABLE` or `CODEX PATH MISSING`, report the running count as **unknown**, never zero. Check the configured companion path and retry its status command. Start jobs on the zero-count rule only after a successful count.
- Open every status with the latest monitor numbers, stamped with the tick time from the tick or `date`, and name the running monitors and the Codex count. If you already reported that tick, say "no new tick since HH:MM" instead of repeating it.
- Answer every count question with the number first.
- Use AskUserQuestion for every decision or action needed from the user. Make decisions that belong to the agent without asking.
- Never say "nothing independent is left". When all slots are full, do read-only work and write the findings where the user can see them.
- Log every mistake in the same turn using the user's own words.
- After every compaction, reread the global `CLAUDE.md`, `AGENTS.md` and the task prompt file, then re-arm all monitors.
- In the final minute before expiry, or when `armed.json` is missing, PreToolUse permits only Monitor, TaskStop, ToolSearch and Read. Start the full new batch with the Monitor tool using the timeout in the denial. Confirm the new heartbeat tick in the new heartbeat task's output, then TaskStop the old batch using its task IDs. Keep the old batch running if the new tick has not arrived. On every Monitor expiry notice, re-arm the batch the same way.
- When the Stop hook reports a stale heartbeat, follow the same re-arm procedure before continuing.
- When the goals change, edit `goals.json`. The next tick prints the new goals. On `CONFIG UNREADABLE` the monitor uses its last readable config and retries on the next tick, initially using the default interval. The Stop hook reads independently and allows the stop if it cannot read the config.

## Stop

When the user directs you to stop, set `"active": false` in `goals.json`, then stop all monitors with TaskStop. If the expiry guard blocks the edit, re-arm the batch first.

## Files

- [scripts/monitor.mjs](scripts/monitor.mjs): each tick writes `.claude/worktrees/heartbeat/heartbeat`, then prints checks, monitor PIDs, the Codex count, goals and files.
- [scripts/stop-hook.mjs](scripts/stop-hook.mjs): blocks once per stop attempt while the heartbeat is older than `intervalMinutes + 1`, or missing.
