import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
export const state = join(projectDir, ".claude/worktrees/heartbeat");

export function readConfig() {
  const value = JSON.parse(readFileSync(join(state, "goals.json"), "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid config");
  }
  return value;
}

export const statusOptions = {
  encoding: "utf8",
  timeout: 60_000,
  stdio: ["ignore", "pipe", "ignore"],
};

export function codexActivity(config) {
  if (typeof config.codex !== "string" || !config.codex.trim()) {
    throw new Error("Missing companion");
  }
  const output = execFileSync(
    process.execPath,
    [config.codex, "status", "--json"],
    {
      ...statusOptions,
      cwd: projectDir,
      env: { ...process.env, CODEX_COMPANION_SESSION_ID: "" },
    },
  );
  const { running, latestFinished } = JSON.parse(output);
  if (!Array.isArray(running)) throw new Error("Invalid companion status");
  // The companion also returns an empty history when its workspace state cannot be read.
  if (!running.length && !latestFinished) {
    throw new Error("No companion job history");
  }

  const now = Date.now();
  const interval = intervalMinutes(config);
  let working = 0;
  let unknown = false;
  const alerts = [];
  for (const job of running) {
    let age;
    try {
      if (!job.logFile) throw new Error();
      age = (now - statSync(resolve(projectDir, job.logFile)).mtimeMs) / 60_000;
      if (!Number.isFinite(age)) throw new Error();
    } catch {
      unknown = true;
      continue;
    }
    if (age < interval) working++;
    else {
      const status = age > 3 * interval ? "DEAD" : "STALLED";
      alerts.push(`CODEX ${status} ${job.id} log ${Math.floor(age)}m`);
    }
  }
  return { running: running.length, working: unknown ? null : working, alerts };
}

export function monitorTimeoutMs(config) {
  const timeout = config.monitorTimeoutMs;
  return Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 1_800_000
    ? timeout
    : 1_800_000;
}

export function rearmInstructions(config) {
  const quote = (arg) => "'" + arg.replaceAll("'", "'\\''") + "'";
  const heartbeat = "node " + quote(join(import.meta.dirname, "monitor.mjs"));
  const commands = (config.monitors ?? []).map((entry) => {
    if (typeof entry.command === "string" && entry.command.trim()) {
      return entry.command;
    }
    return "cd " + quote(entry.cwd) + " && " + entry.argv.map(quote).join(" ");
  });
  if (!commands.includes(heartbeat)) {
    commands.unshift(heartbeat);
  }
  return `Start the full new batch with the Monitor tool (timeout_ms ${monitorTimeoutMs(config)}). Run each command below as a separate Monitor call in one batch. Confirm the new heartbeat tick in the new heartbeat task's output, then TaskStop the old batch using its task IDs.\nCommands:\n${commands.join("\n")}`;
}

export function intervalMinutes(config) {
  const minutes = config.intervalMinutes;
  return Number.isFinite(minutes) &&
    minutes > 0 &&
    minutes * 60_000 <= 2_147_483_647
    ? minutes
    : 10;
}
