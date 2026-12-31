---
name: ci
description: "GitHub Actions rules: workflow validation, Playwright browser install, faster pipelines, flaky tests, status reports. Use when editing .github/workflows, speeding up CI, or when a CI run is red, slow or fails at random."
---

# CI

## Workflows and scripts

- **ALWAYS validate workflow files** with `mise exec arbitre@3 -- arbitre --profile correctness --shellcheck= --pyflakes=` after any edit. Without a file name it checks every workflow. Exit code 0 or it's not valid. Do not use `actionlint` or `node-actionlint`: they report valid runner labels as unknown.
- **Playwright in CI:** No official setup action (deprecated). Use `pnpm exec playwright install --with-deps chromium` to install browser + OS-level system dependencies. Only install the browsers you actually need.
- **Simulate CI locally before pushing:** Run commands with `CI=true GITHUB_ACTIONS=true` to catch tools that auto-detect CI and change behavior.
- **Single validation entry point for CI.** Define one script (e.g. `validate`) that chains lint + typecheck + unit tests + framework-check. CI calls only that.
- **Tag-filtered CI test command.** For test suites where some cases require a live backend or recorded fixtures unsuitable for CI, define a CI-specific script that filters those out (e.g. via tag filter `--tags-filter='!ci-skip'`). Keeps CI deterministic.
- **Separate concerns by script.** `test:unit` (unit only), `test:e2e` (browser/e2e only), `test` (everything concurrently for local), `test:ci` (the filtered subset). Don't overload one script with multiple modes.
- **Check the exact commit SHA** that triggered a CI run. Don't carry stale assumptions about what code is running.
- **Read ALL errors in CI logs.** Download the full log with `gh api repos/.../actions/jobs/<id>/logs`, then grep for FAIL, Error, unhandled, ECONNREFUSED. CI failures often have MULTIPLE root causes — fix all of them, not just the first one.
- **`pnpm test -- --flag` does NOT work** for passing flags through pnpm to the underlying test runner. The `--` makes the runner treat flags as positional args. Define a dedicated script (e.g. `test:ci`) instead of trying to pass flags through.
- **`continue-on-error`** pattern: use when you want to collect results from multiple steps and report them together (e.g. PR comment tables) instead of failing fast.
- **Adding a build step is NOT free.** Estimate build time vs time saved before adding one. A 3min build for marginally faster page serving = net loss.

## Report the state of CI

- **Green means finished.** Call a run green only when its status is `completed` and its conclusion is `success`. Before that, name what passed and what still runs.
- **Read the review remarks after every push:** inline comments, reviews and general comments, also the resolved ones. A green review check says only that the review ran. Check each remark against the code before acting on it.
- **Give the duration with every result:** first job start to the required check, next to the baseline.
- **Read the logs of failed optional jobs too.** They run the same tests, so their failures can reach a required job next.

## Make CI faster

1. Measure first. Take the median of many passing runs with the same jobs, because a single run can be far off. Note the failure rate of the unchanged commit too: without it you cannot tell whether a change helps, and every red run costs a second one.
2. Find the slowest required job. Making any other job faster saves runner minutes, but the pull request waits just as long.
3. Rank the tests by time from the JUnit reports. Ask of each slow one which bug only it catches, then keep it, make it faster, move it to a cheaper test type (a check of a plain function or a store belongs in a node test), or remove it because a named test makes the same assertions.
4. Look for fixed waits, repeated builds and uneven shards before adding machines.
5. Compare two settings on the same runner, and in a second job in the opposite order. Runners differ, and a time from a laptop does not predict a 2-core runner. Compare job times, not summed test times: the sum grows with a second worker because the tests share the cores.
6. When one test fails under a faster setting, read what the test proves. Compare the cost of fixing it with the time the setting saves on every run.
7. Compare the coverage of the runtime code before and after, branch by branch. An equal percentage can hide a lost branch. Covered means that the code ran, not that a test checked the result.

Prefer the built-in behaviour of the tool over a hand-kept list, such as one of slow files. The list goes stale with the next test.

A temporary workflow with a `push` trigger runs before a pull request exists. Say so up front, and make its removal a criterion of the task.

## Fix random failures

A random failure hits every branch, so your own pull request shows only part of it.

1. List the failed runs of all branches and count them per test: `gh api "repos/{owner}/{repo}/actions/workflows/<file>/runs?status=failure&per_page=30"`. Start with the test that turns the most runs red.
2. Stop other changes when a commit fails that changes only docs. The suite is unstable, and every further change hides the cause.
3. Reproduce the failure with the message from CI before changing anything. For browser tests and stories, `svelte-5:vitest` (flake-hygiene reference, when installed) has the conditions of a slow runner, the usual causes and the fixes; `svelte-5:msw` covers mocked requests and `svelte-5:storybook-vitest` covers stories. To run a job on 2 cores in a container, copy its workflow and use `mise exec arbitre@3 -- arbitre run <copy> --event pull_request --job <job>`. If Chrome reports `Socket path too long`, set `TMPDIR` to a short path in the copy.
4. Search the suite for the same pattern and fix the cause once in the shared setup or helper.
5. Ask whether a user on a slow connection hits the same fault. If so, the app has the bug: fix the app and keep the test strict.
6. Before the merge of a setting that slows every test down, such as more workers, run the whole suite with slow clicks, slow typing and late answers. Afterwards read the failed runs of all branches until about 30 runs are through. Three green runs prove little: a failure in one run out of ten stays hidden in them with a chance of 73%.
