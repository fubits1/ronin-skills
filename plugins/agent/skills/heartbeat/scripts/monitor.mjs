import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { basename, join } from 'node:path'
import { codexActivity, intervalMinutes, monitorTimeoutMs, readConfig, state, statusOptions } from './config.mjs'

const startedAt = new Date(performance.timeOrigin).toISOString()

function arm(config) {
	mkdirSync(state, { recursive: true })
	const path = join(state, 'armed.json')
	// SQLite releases the interprocess lock even if a monitor is killed during startup.
	const lock = new DatabaseSync(join(state, 'arm-lock.sqlite'), { timeout: 5000 })
	try {
		lock.exec('BEGIN IMMEDIATE')
		try {
			const current = JSON.parse(readFileSync(path, 'utf8'))
			if (Date.parse(current?.startedAt) > Date.parse(startedAt)) return false
		} catch (error) {
			if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
		}
		writeFileSync(path + '.next', JSON.stringify({ startedAt, timeoutMs: monitorTimeoutMs(config) }))
		renameSync(path + '.next', path)
		return true
	} finally {
		lock.close()
	}
}

let config = {}
let lastWrite

function refreshHeartbeat() {
	const time = Date.now()
	const stamp = new Date(time).toTimeString().slice(0, 8)
	if (time !== lastWrite) {
		try {
			mkdirSync(state, { recursive: true })
			writeFileSync(join(state, 'heartbeat'), stamp + '\n')
			lastWrite = time
		} catch {
			console.log('HEARTBEAT WRITE FAILED')
			return
		}
	}
	return stamp
}

function section(text, title) {
	let fence
	let start
	for (const line of text.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)) {
		const content = line[0].replace(/[\r\n]+$/, '')
		const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(content)
		if (fence) {
			if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined
			continue
		}
		if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
			fence = marker[1]
			continue
		}
		const heading = /^ {0,3}##(?:[ \t]+(.*)|$)/.exec(content)
		if (!heading) continue
		if (start !== undefined) return text.slice(start, line.index)
		if ((heading[1] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim() === title) start = line.index
	}
	return start === undefined ? `MISSING SECTION "${title}"` : text.slice(start)
}

function nonempty(value) {
	return typeof value === 'string' && value.trim().length > 0
}

function argv(value) {
	return Array.isArray(value) && nonempty(value[0]) && value.every(arg => typeof arg === 'string')
}

function entries(key) {
	const value = config[key]
	if (value == null) return []
	if (Array.isArray(value)) return value
	console.log('INVALID ' + key.toUpperCase())
	return []
}

function check(args) {
	if (!argv(args)) return console.log('INVALID CHECK')
	const [command, ...rest] = args
	try {
		const output = execFileSync(command, rest, { encoding: 'utf8', timeout: 60_000, stdio: 'pipe' })
		console.log(`CHECK ${command} ${rest.join(' ')}\n` + output.trim())
	} catch (error) {
		const heading = `CHECK FAILED ${basename(command)} ${rest.join(' ').slice(0, 40)}`.trimEnd()
		const output = error.stdout?.trim() || error.stderr?.trim().split(/\r?\n/, 1)[0]
		console.log(output ? heading + '\n' + output : heading)
	}
}

function probe(entry) {
	if (nonempty(entry?.description) && nonempty(entry.command) && entry.matcher === undefined) return
	if (!nonempty(entry?.name) || !nonempty(entry.matcher) || !argv(entry.argv) || !nonempty(entry.cwd)) {
		return console.log('INVALID MONITOR')
	}
	const pattern = entry.matcher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	let status
	try {
		const pids = execFileSync('pgrep', ['-f', '--', pattern], statusOptions).trim()
		status = pids ? 'pid ' + pids.split(/\s+/).join(' ') : 'PROBE FAILED'
	} catch (error) {
		status = error.status === 1 && !error.code && !error.signal ? 'DOWN' : 'PROBE FAILED'
	}
	console.log(`MONITOR ${entry.name} ${status}`)
}

function codexStatus() {
	if (!nonempty(config.codex)) return console.log('CODEX PATH MISSING')
	try {
		const { running, working, alerts } = codexActivity(config)
		console.log(`CODEX RUNNING ${running}${running ? '' : ' (start Codex jobs now)'}`)
		console.log('CODEX WORKING ' + (working ?? 'UNKNOWN'))
		for (const alert of alerts) console.log(alert)
	} catch {
		console.log('CODEX STATUS UNAVAILABLE')
	}
}

function printFile(entry) {
	if (!nonempty(entry?.path) || (entry.sections != null && !(Array.isArray(entry.sections) && entry.sections.every(nonempty)))) {
		return console.log('INVALID FILE')
	}
	let text
	try {
		text = readFileSync(entry.path, 'utf8')
	} catch {
		return console.log('FILE UNREADABLE ' + entry.path)
	}
	const parts = entry.sections ? entry.sections.map(title => section(text, title)) : [text]
	for (const part of parts) process.stdout.write(part.endsWith('\n') ? part : part + '\n')
}

function tick(first = false) {
	try {
		config = readConfig()
	} catch {
		console.log('CONFIG UNREADABLE')
	}
	if (first) {
		try {
			if (!arm(config)) return
		} catch {
			console.error('ARMED RECORD WRITE FAILED')
			setTimeout(() => tick(true), 1000)
			return
		}
	}
	const stamp = refreshHeartbeat()
	if (stamp) console.log(`HEARTBEAT ${stamp} active=${config.active === true}`)
	for (const args of entries('checks')) {
		check(args)
		refreshHeartbeat()
	}
	for (const entry of entries('monitors')) {
		probe(entry)
		refreshHeartbeat()
	}
	codexStatus()
	for (const goal of entries('goals')) console.log(typeof goal === 'string' ? 'GOAL ' + goal : 'INVALID GOAL')
	for (const entry of entries('printFiles')) printFile(entry)
	refreshHeartbeat()
	setTimeout(tick, intervalMinutes(config) * 60_000)
}

tick(true)
