import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cpus, loadavg } from 'node:os'
import { codexActivity, intervalMinutes, rearmInstructions, readConfig, state } from './config.mjs'

function idleReason(config) {
	const measurements = []
	let belowMinimum = false
	if (Number.isFinite(config.minCpuPercent)) {
		try {
			const percent = loadavg()[0] / cpus().length * 100
			if (!Number.isFinite(percent) || percent < 0) throw new Error()
			measurements.push(`CPU load ${Number(percent.toFixed(2))}% (minimum ${config.minCpuPercent}%)`)
			if (percent < config.minCpuPercent) belowMinimum = true
		} catch {
			console.error('CPU LOAD UNAVAILABLE')
		}
	}
	if (Number.isInteger(config.minWorkingCodexJobs)) {
		try {
			const { working } = codexActivity(config)
			if (working === null) throw new Error()
			measurements.push(`${working} working Codex jobs (minimum ${config.minWorkingCodexJobs})`)
			if (working < config.minWorkingCodexJobs) belowMinimum = true
		} catch {
			console.error('CODEX WORKING COUNT UNAVAILABLE')
		}
	}
	if (belowMinimum) return measurements.join(', ') + '. Start the next open task.'
}

function checkStop() {
	let input
	try {
		input = JSON.parse(readFileSync(0, 'utf8') || '{}')
		if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error()
	} catch {
		console.error('INPUT UNREADABLE')
		return
	}
	if (input.stop_hook_active) return

	let config
	try {
		config = readConfig()
	} catch (error) {
		if (error.code !== 'ENOENT') console.error('CONFIG UNREADABLE')
		return
	}
	if (config.active !== true) return

	let age
	try {
		const minutes = (Date.now() - statSync(join(state, 'heartbeat')).mtimeMs) / 60_000
		if (minutes > intervalMinutes(config) + 1) age = `${Math.round(minutes)} minutes old`
	} catch (error) {
		age = error.code === 'ENOENT' ? 'missing' : 'unreadable'
	}
	const reasons = []
	if (age) reasons.push(`heartbeat stale: ${age}. ${rearmInstructions(config)}`)
	const idle = idleReason(config)
	if (idle) reasons.push(idle)
	if (reasons.length) console.log(JSON.stringify({ decision: 'block', reason: reasons.join(' ') }))
}

checkStop()
