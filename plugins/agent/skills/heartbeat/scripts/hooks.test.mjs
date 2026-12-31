process.env.CLAUDE_PROJECT_DIR = "/project";

{
  const { default: assert } = await import("node:assert/strict");
  const { default: fs } = await import("node:fs");
  const { syncBuiltinESMExports } = await import("node:module");
  const { join } = await import("node:path");
  const { default: test } = await import("node:test");
  const { state } = await import("./config.mjs");

  const startedAt = "2026-01-01T12:00:00.000Z";
  const armed = { startedAt, timeoutMs: 600_000 };
  const monitors = ["heartbeat", "build", "queue", "logs"].map(
    (description) => ({
      description,
      command: "node " + description + ".mjs",
    }),
  );
  const goals = { active: true, monitorTimeoutMs: 900_000, monitors };
  const missing = Object.assign(new Error(), { code: "ENOENT" });
  let sequence = 0;

  async function run(
    t,
    {
      input = { tool_name: "Bash" },
      config = goals,
      record = armed,
      remaining = 0,
    } = {},
  ) {
    const output = [];
    const errors = [];
    const files = new Map([
      [0, input],
      [join(state, "goals.json"), config],
      [join(state, "armed.json"), record],
    ]);
    const read = fs.readFileSync;
    t.mock.method(fs, "readFileSync", (path, options) => {
      if (!files.has(path)) return read(path, options);
      const value = files.get(path);
      if (value instanceof Error) throw value;
      return typeof value === "string" ? value : JSON.stringify(value);
    });
    t.mock.method(
      Date,
      "now",
      () => Date.parse(startedAt) + armed.timeoutMs - remaining,
    );
    t.mock.method(console, "log", (line) => output.push(JSON.parse(line)));
    t.mock.method(console, "error", (line) => errors.push(line));
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    await import("./pretool-hook.mjs?test=" + ++sequence);
    return { output, errors };
  }

  for (const [name, options, expiry] of [
    ["missing armed.json", { record: missing }, /unknown/i],
    ["expired", { remaining: -1 }, /2026-01-01T12:10:00.000Z/],
    [
      "exactly one minute before expiry",
      { remaining: 60_000 },
      /2026-01-01T12:10:00.000Z/,
    ],
  ]) {
    test(name, async (t) => {
      const { output, errors } = await run(t, options);
      assert.deepEqual(errors, []);
      assert.equal(output.length, 1);
      const { hookEventName, permissionDecision, permissionDecisionReason } =
        output[0].hookSpecificOutput;
      assert.equal(hookEventName, "PreToolUse");
      assert.equal(permissionDecision, "deny");
      assert.match(permissionDecisionReason, expiry);
      assert.match(permissionDecisionReason, /Monitor tool.*one batch/);
      assert.match(permissionDecisionReason, /timeout_ms 900000/);
      for (const { command } of monitors) {
        assert.ok(permissionDecisionReason.includes(command));
      }
    });
  }

  for (const [name, options] of [
    ["61 seconds before expiry", { remaining: 61_000 }],
    ["fresh", { remaining: armed.timeoutMs }],
    ["inactive", { config: { active: false }, record: missing }],
    ...["Monitor", "TaskStop", "ToolSearch", "Read"].map((tool_name) => [
      tool_name,
      { input: { tool_name } },
    ]),
  ]) {
    test(name + " allows the call", async (t) => {
      assert.deepEqual(await run(t, options), { output: [], errors: [] });
    });
  }

  test("legacy process monitors retain the working directory and argument boundaries", async (t) => {
    const config = {
      active: true,
      monitors: [
        {
          name: "old",
          matcher: "worker",
          cwd: "/my work",
          argv: ["worker", "it's running"],
        },
      ],
    };
    const { output } = await run(t, { config });
    const reason = output[0].hookSpecificOutput.permissionDecisionReason;
    assert.ok(reason.includes("cd '/my work' && 'worker' 'it'\\''s running'"));
    assert.match(reason, /timeout_ms 1800000/);
    assert.ok(
      reason.includes(
        "node '" + join(import.meta.dirname, "monitor.mjs") + "'",
      ),
    );
  });

  const heartbeat = "node '" + join(import.meta.dirname, "monitor.mjs") + "'";

  test("a configured heartbeat monitor command is listed once", async (t) => {
    const config = {
      active: true,
      monitors: [{ description: "heartbeat", command: heartbeat }],
    };
    const { output } = await run(t, { config });
    const reason = output[0].hookSpecificOutput.permissionDecisionReason;
    assert.equal(reason.split("\n").filter((l) => l === heartbeat).length, 1);
  });

  test("a command that only contains the monitor path does not replace the heartbeat monitor", async (t) => {
    const tail =
      "tail -f '" + join(import.meta.dirname, "monitor.mjs") + ".log'";
    const config = {
      active: true,
      monitors: [{ description: "log", command: tail }],
    };
    const { output } = await run(t, { config });
    const lines =
      output[0].hookSpecificOutput.permissionDecisionReason.split("\n");
    assert.ok(lines.includes(heartbeat));
    assert.ok(lines.includes(tail));
  });

  for (const key of ["config", "record", "input"]) {
    test("malformed " + key + " fails open", async (t) => {
      const { output, errors } = await run(t, { [key]: '{"private-data"' });
      assert.deepEqual(output, []);
      assert.equal(errors.length, 1);
      assert.doesNotMatch(errors[0], /private-data/);
    });
  }

  test("gapless re-arm order in the denial", async (t) => {
    const { output } = await run(t);
    assert.match(
      output[0].hookSpecificOutput.permissionDecisionReason,
      /start the full new batch with the Monitor tool[\s\S]*confirm the new heartbeat tick[\s\S]*TaskStop the old batch/i,
    );
  });
}

{
  const { default: assert } = await import("node:assert/strict");
  const { default: fs } = await import("node:fs");
  const { default: os } = await import("node:os");
  const { default: childProcess } = await import("node:child_process");
  const { syncBuiltinESMExports } = await import("node:module");
  const { join } = await import("node:path");
  const { default: test } = await import("node:test");

  const project = "/project";
  const state = join(project, ".claude/worktrees/heartbeat");
  const missing = Object.assign(new Error(), { code: "ENOENT" });
  const denied = Object.assign(new Error(), { code: "EACCES" });
  const now = 1_000_000;
  let sequence = 0;

  async function stop(
    t,
    {
      input = "{}",
      config = { active: true },
      age = 0,
      statError,
      load = 1.8,
      logs = [],
      status,
    } = {},
  ) {
    t.mock.method(os, "loadavg", () => [load, 0, 0]);
    t.mock.method(os, "cpus", () => Array(4));
    t.mock.method(childProcess, "execFileSync", (command, args, options) => {
      assert.equal(command, process.execPath);
      assert.deepEqual(args, ["companion", "status", "--json"]);
      const running = logs.map((_, i) => ({
        id: String(i),
        logFile: "log-" + i,
      }));
      return status
        ? status(options, running)
        : JSON.stringify({ running, latestFinished: { id: "finished" } });
    });
    const output = [];
    const diagnostics = [];
    const reads = [];
    const exited = new Error("exited");
    t.mock.method(process, "exit", (code) => {
      assert.equal(code, 0);
      throw exited;
    });
    t.mock.method(console, "log", (line) => output.push(JSON.parse(line)));
    t.mock.method(console, "error", (line) => diagnostics.push(line));
    t.mock.method(Date, "now", () => now);
    const read = fs.readFileSync;
    t.mock.method(fs, "readFileSync", (path, options) => {
      if (path !== 0 && path !== state + "/goals.json") {
        return read(path, options);
      }
      reads.push(path);
      const value = path === 0 ? input : config;
      if (value instanceof Error) throw value;
      return typeof value === "string" ? value : JSON.stringify(value);
    });
    t.mock.method(fs, "existsSync", (path) =>
      path === state + "/goals.json"
        ? config !== missing
        : statError !== missing,
    );
    t.mock.method(fs, "statSync", (path) => {
      const logPrefix = join(project, "log-");
      if (path.startsWith(logPrefix)) {
        const minutes = logs[Number(path.slice(logPrefix.length))];
        if (minutes === null) throw denied;
        return { mtimeMs: now - minutes * 60_000 };
      }
      assert.equal(path, state + "/heartbeat");
      if (statError) throw statError;
      return { mtimeMs: now - age * 60_000 };
    });
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    try {
      await import("./stop-hook.mjs?test=" + ++sequence);
    } catch (error) {
      if (error !== exited) throw error;
    }
    return { output, diagnostics, reads };
  }

  const goals = {
    active: true,
    intervalMinutes: 2,
    codex: "companion",
    minCpuPercent: 80,
    minWorkingCodexJobs: 3,
  };

  for (const [label, load, logs, reasons] of [
    ["both below minimum", 1.8, [1, 3, 7], [/45%/, /1 working Codex job/i]],
    ["CPU alone below minimum", 1.8, [0, 1, 1.9], [/45%/]],
    ["jobs alone below minimum", 3.2, [], [/0 working Codex jobs/i]],
    ["both at minimum", 3.2, [0, 1, 1.9], []],
    [
      "exactly one interval old is stalled",
      3.2,
      [0, 1, 2, 7],
      [/2 working Codex jobs/i],
    ],
  ]) {
    test("idle goals: " + label, async (t) => {
      const { output, diagnostics } = await stop(t, {
        config: goals,
        load,
        logs,
      });
      assert.deepEqual(diagnostics, []);
      assert.equal(output.length, reasons.length ? 1 : 0);
      if (reasons.length) {
        assert.equal(output[0].decision, "block");
        for (const reason of reasons) assert.match(output[0].reason, reason);
        assert.match(output[0].reason, /start the next open task/i);
      }
    });
  }

  for (const [label, visible] of [
    ["project directory", (options) => options.cwd === project],
    [
      "workspace-wide companion status",
      (options) => options.env && !options.env.CODEX_COMPANION_SESSION_ID,
    ],
  ]) {
    test("idle goals: " + label, async (t) => {
      const previousEnv = process.env;
      process.env = {
        ...previousEnv,
        CODEX_COMPANION_SESSION_ID: "test-session",
      };
      t.after(() => {
        process.env = previousEnv;
      });
      const { output, diagnostics } = await stop(t, {
        config: goals,
        load: 3.2,
        logs: [0, 1, 1, 7],
        status: (options, running) =>
          JSON.stringify({ running: visible(options) ? running : [] }),
      });
      assert.deepEqual(output, []);
      assert.deepEqual(diagnostics, []);
    });
  }

  for (const [label, status] of [
    [
      "failed command",
      () => {
        throw denied;
      },
    ],
    ["empty stdout", () => ""],
    ["missing running list", () => "{}"],
    [
      "empty companion state",
      () => '{"running":[],"latestFinished":null,"recent":[]}',
    ],
  ]) {
    test("idle goals: " + label + " fails open", async (t) => {
      const { output, diagnostics } = await stop(t, {
        config: goals,
        load: 3.2,
        status,
      });
      assert.deepEqual(output, []);
      assert.deepEqual(diagnostics, ["CODEX WORKING COUNT UNAVAILABLE"]);
    });
  }

  test("idle goals: unavailable measurements fail open with diagnostics", async (t) => {
    const { output, diagnostics } = await stop(t, {
      config: goals,
      load: NaN,
      logs: [null],
    });
    assert.deepEqual(output, []);
    assert.match(diagnostics.join(" "), /CPU/i);
    assert.match(diagnostics.join(" "), /Codex/i);
  });

  test("idle goals: unknown job count still enforces measured CPU", async (t) => {
    const { output, diagnostics } = await stop(t, {
      config: goals,
      logs: [null],
    });
    assert.match(diagnostics.join(" "), /Codex/i);
    assert.match(output[0].reason, /45%/);
  });

  test("stale heartbeat uses the configured Monitor timeout", async (t) => {
    const { output } = await stop(t, {
      config: { active: true, monitorTimeoutMs: 300_000 },
      statError: missing,
    });
    assert.match(output[0].reason, /timeout_ms 300000/);
  });

  for (const [label, options, reason, diagnostic] of [
    ["empty stdin", { input: "", statError: missing }, "missing"],
    ["unavailable stdin", { input: denied }, null, "INPUT UNREADABLE"],
    ["malformed stdin", { input: "{" }, null, "INPUT UNREADABLE"],
    ["repeat stop", { input: '{"stop_hook_active":true}', config: denied }],
    ["missing config", { config: missing }],
    ["invalid JSON", { config: "{" }, null, "CONFIG UNREADABLE"],
    ["malformed config", { config: "null" }, null, "CONFIG UNREADABLE"],
    ["unreadable config", { config: denied }, null, "CONFIG UNREADABLE"],
    ...[false, "false", "true", 1, undefined].map((active) => [
      "inactive " + String(active) + " " + typeof active,
      { config: { active }, statError: missing },
    ]),
    ["fresh", { age: 1 }],
    ["inclusive default grace", { age: 11 }],
    ["past default grace", { age: 11.001 }, "11 minutes old"],
    [
      "inclusive custom grace",
      { config: { active: true, intervalMinutes: 2 }, age: 3 },
    ],
    [
      "past custom grace",
      { config: { active: true, intervalMinutes: 2 }, age: 3.01 },
      "3 minutes old",
    ],
    ...["10", 0, -1, null].map((intervalMinutes) => [
      "invalid interval " + intervalMinutes,
      { config: { active: true, intervalMinutes }, age: 12 },
      "12 minutes old",
    ]),
    ["unreadable heartbeat", { statError: denied }, "unreadable"],
  ]) {
    test(label, async (t) => {
      const { output, diagnostics, reads } = await stop(t, options);
      assert.deepEqual(diagnostics, diagnostic ? [diagnostic] : []);
      if (reason) {
        assert.equal(output.length, 1);
        assert.equal(output[0].decision, "block");
        assert.ok(output[0].reason.includes(reason));
        assert.match(output[0].reason, /timeout_ms 1800000/);
        assert.ok(
          output[0].reason.includes(
            "node '" + join(import.meta.dirname, "monitor.mjs") + "'",
          ),
        );
      } else assert.deepEqual(output, []);
      if (label === "repeat stop") assert.deepEqual(reads, [0]);
    });
  }

  test("gapless re-arm order in the Stop reason", async (t) => {
    const { output } = await stop(t, { statError: missing });
    assert.match(
      output[0].reason,
      /start the full new batch with the Monitor tool[\s\S]*confirm the new heartbeat tick[\s\S]*TaskStop the old batch/i,
    );
  });
}
