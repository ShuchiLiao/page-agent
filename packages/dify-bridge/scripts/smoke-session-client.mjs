import { WebSocket } from 'ws'

const BRIDGE_WS_URL = process.env.BRIDGE_WS_URL || 'ws://127.0.0.1:8787/ws'
const SESSION_ID = process.env.PAGE_AGENT_SESSION_ID || 'pa_smoke_local'
const BRIDGE_TOKEN = process.env.PAGE_AGENT_BRIDGE_TOKEN || 'change-this-token'
const RESULT_DELAY_MS = Number(process.env.RESULT_DELAY_MS || 100)

function buildBridgeWebSocketUrl() {
	const url = new URL(BRIDGE_WS_URL)
	url.searchParams.set('session_id', SESSION_ID)

	if (BRIDGE_TOKEN) {
		url.searchParams.set('token', BRIDGE_TOKEN)
	}

	return url.toString()
}

function sendJson(ws, payload) {
	if (ws.readyState !== WebSocket.OPEN) return false
	ws.send(JSON.stringify(payload))
	return true
}

function parseMessage(raw) {
	try {
		return JSON.parse(raw.toString())
	} catch {
		return null
	}
}

const wsUrl = buildBridgeWebSocketUrl()
const ws = new WebSocket(wsUrl)

ws.on('open', () => {
	console.log(`[smoke] connected to bridge: ${wsUrl}`)
	console.log(`[smoke] session_id=${SESSION_ID}`)
	console.log('[smoke] now call /api/page-agent/execute from another terminal')
})

ws.on('message', (raw) => {
	const message = parseMessage(raw)

	if (!message) {
		console.warn('[smoke] ignored non-json message:', raw.toString())
		return
	}

	if (message.type === 'registered') {
		console.log(`[smoke] registered by bridge: session_id=${message.session_id}`)
		return
	}

	if (message.type === 'execute') {
		const requestId = message.request_id
		const instruction = message.instruction || ''

		console.log(`[smoke] received execute: request_id=${requestId}`)
		console.log(`[smoke] instruction=${instruction}`)

		setTimeout(() => {
			sendJson(ws, {
				type: 'result',
				request_id: requestId,
				result: {
					success: true,
					data: `smoke ok: ${instruction}`,
					error: null,
					history: [],
				},
			})
		}, RESULT_DELAY_MS)

		return
	}

	if (message.type === 'cancel') {
		console.warn(`[smoke] received cancel: request_id=${message.request_id}`)
		return
	}

	if (message.type === 'error') {
		console.warn('[smoke] bridge error:', message.error)
		return
	}

	console.log('[smoke] received message:', message)
})

ws.on('close', () => {
	console.log('[smoke] disconnected')
})

ws.on('error', (error) => {
	console.error('[smoke] websocket error:', error.message)
	process.exitCode = 1
})

process.on('SIGINT', () => {
	console.log('\n[smoke] closing...')
	ws.close()
})
