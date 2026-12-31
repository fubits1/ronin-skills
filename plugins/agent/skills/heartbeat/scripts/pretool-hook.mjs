import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readConfig, rearmInstructions, state } from './config.mjs'

function checkTool() {
	const { tool_name } = JSON.parse(readFileSync(0, 'utf8'))
	if (typeof tool_name !== 'string' || !tool_name) throw new Error()
	if (['Monitor', 'TaskStop', 'ToolSearch', 'Read'].includes(tool_name)) return

	let config
	try {
		config = readConfig()
	} catch (error) {
		if (error.code === 'ENOENT') return
		throw error
	}
	if (config.active !== true) return

	let expiry = 'unknown (armed.json is missing)'
	try {
		const { startedAt, timeoutMs } = JSON.parse(readFileSync(join(state, 'armed.json'), 'utf8'))
		if (typeof startedAt !== 'string' || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error()
		const expiresAt = Date.parse(startedAt) + timeoutMs
		expiry = new Date(expiresAt).toISOString()
		if (Date.now() < expiresAt - 60_000) return
	} catch (error) {
		if (error.code !== 'ENOENT') throw error
	}

	console.log(JSON.stringify({
		hookSpecificOutput: {
			hookEventName: 'PreToolUse',
			permissionDecision: 'deny',
			permissionDecisionReason: `Monitor expiry is ${expiry}. ${rearmInstructions(config)}`
		}
	}))
}

try {
	checkTool()
} catch {
	console.error('Heartbeat PreToolUse could not check monitor expiry.')
}
