import cors from 'cors'
import express from 'express'
import crypto from 'node:crypto'
import http from 'node:http'
import { WebSocketServer } from 'ws'

const HOST = process.env.PAGE_AGENT_BRIDGE_HOST || '0.0.0.0'
const PORT = Number(process.env.PAGE_AGENT_BRIDGE_PORT || 8787)

const app = express()

app.use(cors())
app.use(express.json({ limit: '1mb' }))

const server = http.createServer(app)
const wss = new WebSocketServer({ server, path: '/ws' })

const sessions = new Map()
const pendingRequests = new Map()

function nowIso() {
	return new Date().toISOString()
}

function isWsOpen(ws) {
	return ws && ws.readyState === ws.OPEN
}

function sendJson(ws, payload) {
	if (!isWsOpen(ws)) return false
	ws.send(JSON.stringify(payload))
	return true
}

function normalizeError(error) {
	if (!error) return 'Unknown error'
	if (typeof error === 'string') return error
	if (error.message) return error.message
	return JSON.stringify(error)
}

function waitForResult({ requestId, timeoutMs }) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			pendingRequests.delete(requestId)
			reject(new Error(`PageAgent execution timed out after ${timeoutMs}ms`))
		}, timeoutMs)

		pendingRequests.set(requestId, {
			resolve: (value) => {
				clearTimeout(timer)
				pendingRequests.delete(requestId)
				resolve(value)
			},
			reject: (error) => {
				clearTimeout(timer)
				pendingRequests.delete(requestId)
				reject(error)
			},
		})
	})
}

wss.on('connection', (ws, req) => {
	const url = new URL(req.url, `http://${req.headers.host}`)
	const sessionId = url.searchParams.get('session_id') || 'default'

	sessions.set(sessionId, {
		sessionId,
		ws,
		connectedAt: nowIso(),
		lastSeenAt: nowIso(),
	})

	console.log(`[bridge] browser connected: session_id=${sessionId}`)

	sendJson(ws, {
		type: 'registered',
		session_id: sessionId,
		connected_at: nowIso(),
	})

	ws.on('message', (raw) => {
		let message

		try {
			message = JSON.parse(raw.toString())
		} catch (error) {
			console.warn('[bridge] invalid json from browser:', raw.toString())
			return
		}

		const session = sessions.get(sessionId)

		if (session) {
			session.lastSeenAt = nowIso()
		}

		if (message.type === 'result') {
			const pending = pendingRequests.get(message.request_id)

			if (!pending) {
				console.warn(`[bridge] no pending request: ${message.request_id}`)
				return
			}

			pending.resolve(message.result)
			return
		}

		if (message.type === 'error') {
			const pending = pendingRequests.get(message.request_id)

			if (!pending) {
				console.warn(`[bridge] no pending request: ${message.request_id}`)
				return
			}

			pending.reject(new Error(normalizeError(message.error)))
			return
		}

		if (message.type === 'log') {
			console.log(`[browser:${sessionId}]`, message.message)
			return
		}
	})

	ws.on('close', () => {
		const current = sessions.get(sessionId)

		if (current?.ws === ws) {
			sessions.delete(sessionId)
		}

		console.log(`[bridge] browser disconnected: session_id=${sessionId}`)
	})

	ws.on('error', (error) => {
		console.warn(`[bridge] websocket error: session_id=${sessionId}`, error)
	})
})

app.get('/health', (_req, res) => {
	res.json({
		ok: true,
		service: 'page-agent-dify-bridge',
		sessions: sessions.size,
		time: nowIso(),
	})
})

app.get('/api/page-agent/sessions', (_req, res) => {
	res.json({
		success: true,
		sessions: Array.from(sessions.values()).map((session) => ({
			session_id: session.sessionId,
			connected_at: session.connectedAt,
			last_seen_at: session.lastSeenAt,
			connected: isWsOpen(session.ws),
		})),
	})
})

app.post('/api/page-agent/execute', async (req, res) => {
	const {
		session_id: sessionId = 'default',
		instruction,
		risk_level: riskLevel = 'read_only',
		timeout_seconds: timeoutSeconds = 60,
		return_history: returnHistory = false,
	} = req.body || {}

	if (!instruction || typeof instruction !== 'string') {
		res.status(400).json({
			success: false,
			error: 'Missing required field: instruction',
		})
		return
	}

	const session = sessions.get(sessionId)

	if (!session || !isWsOpen(session.ws)) {
		res.status(409).json({
			success: false,
			error: `No browser PageAgent session connected for session_id=${sessionId}`,
			hint: 'Inject page-agent.demo.js with bridge=true and the same sessionId first.',
		})
		return
	}

	const requestId = crypto.randomUUID()
	const timeoutMs = Math.max(1, Number(timeoutSeconds)) * 1000

	const sent = sendJson(session.ws, {
		type: 'execute',
		request_id: requestId,
		session_id: sessionId,
		instruction,
		risk_level: riskLevel,
		timeout_seconds: timeoutSeconds,
		created_at: nowIso(),
	})

	if (!sent) {
		res.status(409).json({
			success: false,
			error: `Browser PageAgent session is not open for session_id=${sessionId}`,
		})
		return
	}

	try {
		const result = await waitForResult({
			requestId,
			timeoutMs,
		})

		const response = {
			success: Boolean(result?.success),
			data: result?.data ?? null,
			error: result?.error ?? null,
			request_id: requestId,
			session_id: sessionId,
		}

		if (returnHistory) {
			response.history = result?.history ?? []
			response.raw = result
		}

		res.json(response)
	} catch (error) {
		res.status(504).json({
			success: false,
			error: normalizeError(error),
			request_id: requestId,
			session_id: sessionId,
		})
	}
})

server.listen(PORT, HOST, () => {
	console.log(`[bridge] listening on http://${HOST}:${PORT}`)
	console.log(`[bridge] websocket endpoint: ws://${HOST}:${PORT}/ws`)
})
