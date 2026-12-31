import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";

/**
 * monitor.mjs imports DatabaseSync as a named binding of node:sqlite, which
 * syncBuiltinESMExports() does not rebind, so the arm lock opens a real database
 * file in the state directory. The state directory therefore has to exist for real.
 * It lives in a throwaway probe-* directory next to this file, removed after the run.
 */
const project = fs.mkdtempSync(join(import.meta.dirname, "probe-"));
process.env.CLAUDE_PROJECT_DIR = project;
const state = join(project, ".claude/worktrees/heartbeat");
fs.mkdirSync(state, { recursive: true });
after(() => fs.rmSync(project, { recursive: true, force: true }));
const watcher = {
  name: "worker",
  matcher: "-watch.mjs",
  argv: ["node", "-watch.mjs"],
  cwd: "/work",
};
const statusOptions = {
  encoding: "utf8",
  timeout: 60_000,
  stdio: ["ignore", "pipe", "ignore"],
};
let sequence = 0;

async function monitor(
  t,
  config,
  { files = {}, execute, write, realTimers = false } = {},
) {
  const lines = [];
  const writes = [];
  const dirs = [];
  const runtime = { config };
  const read = fs.readFileSync;
  if (!realTimers) {
    t.mock.timers.enable({
      apis: ["setInterval", "setTimeout", "Date"],
      now: 1_000_000,
    });
  } else {
    const handles = new Set();
    for (const api of ["setTimeout", "setInterval"]) {
      const schedule = globalThis[api];
      t.mock.method(globalThis, api, (...args) => {
        const handle = schedule(...args);
        handles.add(handle);
        return handle;
      });
    }
    t.after(() => handles.forEach(clearTimeout));
  }
  t.mock.method(console, "log", (line) => lines.push(line));
  const writeOutput = process.stdout.write.bind(process.stdout);
  t.mock.method(process.stdout, "write", (chunk, ...args) => {
    if (typeof chunk !== "string") return writeOutput(chunk, ...args);
    lines.push(chunk);
    return true;
  });
  t.mock.method(fs, "renameSync", (from, to) => {
    files[to] = files[from];
    writes.push([to, files[to]]);
  });
  t.mock.method(fs, "mkdirSync", (...args) => dirs.push(args));
  t.mock.method(fs, "writeFileSync", (...args) => {
    if (args[0] === state + "/armed.json.next") files[args[0]] = args[1];
    else writes.push(args);
    write?.(...args);
  });
  t.mock.method(fs, "readFileSync", (path, options) => {
    if (path === state + "/goals.json") {
      if (runtime.config instanceof Error) throw runtime.config;
      return typeof runtime.config === "string"
        ? runtime.config
        : JSON.stringify(runtime.config);
    }
    if (Object.hasOwn(files, path)) {
      if (files[path] instanceof Error) throw files[path];
      return files[path];
    }
    if (path === state + "/armed.json") {
      throw Object.assign(new Error(), { code: "ENOENT" });
    }
    return read(path, options);
  });
  t.mock.method(
    childProcess,
    "execFileSync",
    execute ?? (() => assert.fail("unexpected subprocess")),
  );
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  await import("./monitor.mjs?test=" + ++sequence);
  return { runtime, lines, writes, dirs };
}

test("ordered checks pass exact argv and options, retain multiline stdout and continue after timeout", async (t) => {
  const arg = "1234567890".repeat(4);
  const checks = [
    ["ok", "two words", "*"],
    ["/bin/check", arg + "overflow"],
    ["quiet"],
  ];
  const calls = [];
  const { lines } = await monitor(
    t,
    { checks, goals: ["done"] },
    {
      execute(command, args, options) {
        calls.push([command, args, options]);
        if (command === "ok") return "one\ntwo\n";
        throw Object.assign(new Error(), {
          code: "ETIMEDOUT",
          stdout: command === "quiet" ? "" : "partial\nresult",
          stderr: "first\nsecond",
        });
      },
    },
  );
  assert.deepEqual(
    calls,
    checks.map(([command, ...args]) => [
      command,
      args,
      { encoding: "utf8", timeout: 60_000, stdio: "pipe" },
    ]),
  );
  assert.deepEqual(lines.slice(1), [
    "CHECK ok two words *\none\ntwo",
    "CHECK FAILED check " + arg + "\npartial\nresult",
    "CHECK FAILED quiet\nfirst",
    "CODEX PATH MISSING",
    "GOAL done",
  ]);
});

for (const [result, status] of [
  ["12\n34\n", "pid 12 34"],
  ["", "PROBE FAILED"],
  [1, "DOWN"],
  [2, "PROBE FAILED"],
  ["ENOENT", "PROBE FAILED"],
  ["ETIMEDOUT", "PROBE FAILED"],
]) {
  test(
    "literal pgrep matcher with result " + JSON.stringify(result),
    async (t) => {
      const calls = [];
      const { lines } = await monitor(
        t,
        { monitors: [watcher], goals: ["after"] },
        {
          execute(command, args, options) {
            calls.push([command, args, options]);
            if (typeof result === "number") {
              throw Object.assign(new Error(), { status: result });
            }
            if (result.startsWith("E")) {
              throw Object.assign(new Error(), { code: result });
            }
            return result;
          },
        },
      );
      assert.deepEqual(calls, [
        ["pgrep", ["-f", "--", "-watch\\.mjs"], statusOptions],
      ]);
      assert.ok(lines.includes("MONITOR worker " + status));
      assert.equal(lines.at(-1), "GOAL after");
    },
  );
}

for (const [label, output, expected] of [
  ["two", '{"running":[{},{}]}', "CODEX RUNNING 2"],
  [
    "zero",
    '{"running":[],"latestFinished":{"id":"finished"}}',
    "CODEX RUNNING 0 (start Codex jobs now)",
  ],
  [
    "empty workspace history",
    '{"running":[],"latestFinished":null,"recent":[]}',
  ],
  ["nonzero", { status: 2 }],
  ["timeout", { code: "ETIMEDOUT" }],
  ["bad JSON", "{"],
  ["null", "null"],
  ["primitive", "42"],
  ["absent field", "{}"],
  ["wrong field type", '{"running":{}}'],
]) {
  test("companion " + label, async (t) => {
    const calls = [];
    const { lines } = await monitor(
      t,
      {
        codex: "companion",
        goals: ["one", "two"],
        printFiles: [{ path: "report" }],
      },
      {
        files: { report: "  body\n" },
        execute(command, args, { env, ...options }) {
          calls.push([command, args, options]);
          if (typeof output !== "string") {
            throw Object.assign(new Error(), output);
          }
          return output;
        },
      },
    );
    assert.deepEqual(calls, [
      [
        process.execPath,
        ["companion", "status", "--json"],
        { ...statusOptions, cwd: project },
      ],
    ]);
    const status = expected
      ? [expected, "CODEX WORKING " + (label === "two" ? "UNKNOWN" : "0")]
      : ["CODEX STATUS UNAVAILABLE"];
    assert.deepEqual(lines.slice(1), [
      ...status,
      "GOAL one",
      "GOAL two",
      "  body\n",
    ]);
  });
}

for (const config of [
  {},
  {
    active: false,
    codex: "",
    checks: null,
    monitors: null,
    goals: null,
    printFiles: null,
  },
  { active: "false" },
]) {
  test(
    "optional lists, boolean active and missing companion " +
      JSON.stringify(config),
    async (t) => {
      const { lines } = await monitor(t, config);
      assert.match(lines[0], /^HEARTBEAT \d\d:\d\d:\d\d active=false$/);
      assert.deepEqual(lines.slice(1), ["CODEX PATH MISSING"]);
    },
  );
}

test("log age separates working, stalled and dead jobs on every tick", async (t) => {
  const ages = { fresh: 1, late: 3, boundary: 6, old: 7 };
  t.mock.method(fs, "statSync", (path) => ({
    mtimeMs: Date.now() - ages[path.split("/").at(-1)] * 60_000,
  }));
  const running = Object.keys(ages).map((id) => ({ id, logFile: id }));
  const { lines } = await monitor(
    t,
    { codex: "companion", intervalMinutes: 2 },
    {
      execute: () => JSON.stringify({ running }),
    },
  );
  for (let tick = 0; tick < 2; tick++) {
    assert.deepEqual(
      lines.filter((line) => line.startsWith("CODEX DEAD")),
      ["CODEX DEAD old log 7m"],
    );
    assert.deepEqual(
      lines.filter((line) => line.startsWith("CODEX STALLED")),
      ["CODEX STALLED late log 3m", "CODEX STALLED boundary log 6m"],
    );
    assert.ok(lines.includes("CODEX WORKING 1"));
    lines.length = 0;
    t.mock.timers.tick(120_000);
  }
});

test("malformed entries are diagnosed and valid siblings run", async (t) => {
  const { lines } = await monitor(
    t,
    {
      checks: [null, ["ok"]],
      monitors: ["legacy"],
      goals: [null, "after"],
      printFiles: [null, { path: "report" }],
    },
    {
      execute: () => "yes",
      files: { report: "final" },
    },
  );
  assert.deepEqual(lines.slice(1), [
    "INVALID CHECK",
    "CHECK ok \nyes",
    "INVALID MONITOR",
    "CODEX PATH MISSING",
    "INVALID GOAL",
    "GOAL after",
    "INVALID FILE",
    "final\n",
  ]);
});

test("timers refresh exact heartbeat state and reload goals, files, checks and delay", async (t) => {
  const { dirs, writes, lines, runtime } = await monitor(
    t,
    { active: true, goals: ["initial"] },
    { files: { report: "new file" }, execute: () => "ok" },
  );
  assert.deepEqual(dirs[0], [state, { recursive: true }]);
  assert.match(lines[0], /^HEARTBEAT \d\d:\d\d:\d\d active=true$/);
  assert.ok(lines.includes("GOAL initial"));
  assert.deepEqual(JSON.parse(writes[0][1]), {
    startedAt: new Date(performance.timeOrigin).toISOString(),
    timeoutMs: 1_800_000,
  });
  assert.equal(writes[0][0], state + "/armed.json");
  const verifyWrite = () =>
    assert.deepEqual(writes.at(-1), [
      state + "/heartbeat",
      new Date().toTimeString().slice(0, 8) + "\n",
    ]);
  verifyWrite();
  runtime.config = {
    intervalMinutes: 2,
    checks: [["updated"]],
    goals: ["changed"],
    printFiles: [{ path: "report" }],
  };
  t.mock.timers.tick(599_999);
  assert.equal(writes.length, 2);
  lines.length = 0;
  t.mock.timers.tick(1);
  verifyWrite();
  assert.deepEqual(lines.slice(1), [
    "CHECK updated \nok",
    "CODEX PATH MISSING",
    "GOAL changed",
    "new file\n",
  ]);
  t.mock.timers.tick(119_999);
  assert.equal(writes.length, 3);
  t.mock.timers.tick(1);
  assert.equal(writes.length, 4);
  verifyWrite();
});

test("command entries and a custom timeout survive subsequent ticks", async (t) => {
  const { writes, lines, runtime } = await monitor(t, {
    monitorTimeoutMs: 900_000,
    monitors: [{ description: "build", command: "node build.mjs" }],
  });
  const startedAt = new Date(performance.timeOrigin).toISOString();
  runtime.config = { monitorTimeoutMs: 120_000 };
  t.mock.timers.tick(600_000);
  assert.deepEqual(
    writes
      .filter(([path]) => path === state + "/armed.json")
      .map(([, data]) => JSON.parse(data)),
    [{ startedAt, timeoutMs: 900_000 }],
  );
  assert.ok(!lines.includes("INVALID MONITOR"));
});

test("config read failures retry and retain last valid config and cadence", async (t) => {
  const { lines, runtime } = await monitor(t, new Error("missing"));
  assert.ok(lines.includes("CONFIG UNREADABLE"));
  runtime.config = { intervalMinutes: 1, goals: ["saved"] };
  t.mock.timers.tick(600_000);
  for (const invalid of ["{", "null", "[]", new Error("denied")]) {
    lines.length = 0;
    runtime.config = invalid;
    t.mock.timers.tick(60_000);
    assert.ok(lines.includes("CONFIG UNREADABLE"));
    assert.ok(lines.includes("GOAL saved"));
  }
  runtime.config = { goals: ["restored"] };
  t.mock.timers.tick(60_000);
  assert.equal(lines.at(-1), "GOAL restored");
});

test("heartbeat write failure reports failure and retries", async (t) => {
  let failed = true;
  const { lines } = await monitor(
    t,
    {},
    {
      write(path) {
        if (failed && path === state + "/heartbeat") throw new Error("denied");
      },
    },
  );
  assert.ok(lines.includes("HEARTBEAT WRITE FAILED"));
  failed = false;
  t.mock.timers.tick(600_000);
  assert.ok(
    lines.some(
      (line) => line.startsWith("HEARTBEAT ") && line.includes("active=false"),
    ),
  );
});

test("file errors continue, exact sections preserve order, fences and whitespace", async (t) => {
  const body = "## Gates\r\n    first  \r\n~~~\r\n## Inside\r\n~~~\r\n\r\n";
  const last = "## Last\n  last  ";
  const report =
    "### Gates\n## Gates archive\n```md\n## Gates\n```\n" + body + last;
  const { lines } = await monitor(
    t,
    {
      printFiles: [
        { path: "missing" },
        { path: "denied" },
        { path: "report", sections: ["Last", "Gates", "Absent"] },
        { path: "report", sections: [] },
        { path: "whole" },
      ],
    },
    {
      files: {
        missing: new Error("ENOENT"),
        denied: new Error("EACCES"),
        report,
        whole: "    whole  \n",
      },
    },
  );
  assert.deepEqual(lines.slice(2), [
    "FILE UNREADABLE missing",
    "FILE UNREADABLE denied",
    last + "\n",
    body,
    'MISSING SECTION "Absent"\n',
    "    whole  \n",
  ]);
});

test("real timer fires again and reports a missing companion", async (t) => {
  const { lines } = await monitor(
    t,
    { intervalMinutes: 0.0001 },
    { realTimers: true },
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(lines.filter((line) => line === "CODEX PATH MISSING").length >= 2);
});

test("slow sequential checks keep the heartbeat fresh through completion", async (t) => {
  const { writes } = await monitor(
    t,
    { checks: [["first"], ["second"], ["third"]] },
    {
      execute() {
        t.mock.timers.tick(59_000);
        return "ok";
      },
    },
  );
  assert.ok(writes.length >= 3);
  assert.equal(writes.at(-1)[1], new Date().toTimeString().slice(0, 8) + "\n");
});

test("trigger, restart contract, registration, status, compaction and shutdown instructions", () => {
  const skill = fs.readFileSync(
    new URL("../SKILL.md", import.meta.url),
    "utf8",
  );
  const prompt = skill
    .match(/```text\n([\s\S]*?)```/)[1]
    .trim()
    .split("\n");
  assert.equal(prompt[0], "/heartbeat");
  assert.deepEqual(
    prompt.slice(1).map((line) => line.trim().split(":")[0]),
    ["goals", "monitors", "codex", "printFiles", "checks"],
  );
  const example = JSON.parse(skill.match(/```json\n([\s\S]*?)```/)[1]);
  for (const field of ["name", "matcher", "argv", "cwd"]) {
    assert.ok(prompt[2].includes(field));
    assert.ok(skill.includes("`" + field + "`"));
  }
  assert.deepEqual(Object.keys(example.monitors[0]), [
    "description",
    "command",
  ]);
  assert.match(
    skill,
    /PreToolUse:\n    - matcher: "\*"[\s\S]*heartbeat\/scripts\/pretool-hook\.mjs/,
  );
  assert.doesNotMatch(skill, /\d{4}-\d{2}-\d{2}|\b\d{2}:\d{2}\b/);
  for (const rule of [
    /Stop:[\s\S]*heartbeat\/scripts\/stop-hook\.mjs/,
    /one active heartbeat session/i,
    /first tick/i,
    /Monitor expiry.*re-arm/i,
    /compaction.*task prompt.*re-arm/i,
    /brief.*command and working directory.*AGENTS.md.*environment variables/i,
    /status.*tick time/i,
    /CODEX STATUS UNAVAILABLE.*unknown.*zero/i,
    /"active": false.*TaskStop/,
  ]) {
    assert.match(skill, rule);
  }
});

test("state directory derives from CLAUDE_PROJECT_DIR, else from the working directory", async (t) => {
  t.after(() => {
    process.env.CLAUDE_PROJECT_DIR = project;
  });
  process.env.CLAUDE_PROJECT_DIR = "/set/project";
  const configured = await import("./config.mjs?derive=set");
  assert.equal(
    configured.state,
    join("/set/project", ".claude/worktrees/heartbeat"),
  );
  delete process.env.CLAUDE_PROJECT_DIR;
  const fallback = await import("./config.mjs?derive=unset");
  assert.equal(
    fallback.state,
    join(process.cwd(), ".claude/worktrees/heartbeat"),
  );
});

test("gapless re-arm preserves the record of a newer process", async (t) => {
  const path = state + "/armed.json";
  const newer = JSON.stringify({
    startedAt: new Date(Date.now() + 60_000).toISOString(),
    timeoutMs: 300_000,
  });
  const files = { [path]: newer };
  await monitor(
    t,
    {},
    {
      files,
      write(target, data) {
        files[target] = data;
      },
    },
  );
  assert.equal(files[path], newer);
});
