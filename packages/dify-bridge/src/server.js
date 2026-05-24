import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

dotenv.config({
	path: fs.existsSync(path.join(__dirname, '../.env'))
		? path.join(__dirname, '../.env')
		: undefined,
})

function readPositiveNumberEnv(name, defaultValue) {
	const value = Number(process.env[name])

	if (!Number.isFinite(value) || value <= 0) {
		return defaultValue
	}

	return value
}

const EXECUTE_DEFAULT_TIMEOUT_SECONDS = readPositiveNumberEnv(
	'PAGE_AGENT_EXECUTE_DEFAULT_TIMEOUT_SECONDS',
	180
)

const EXECUTE_MAX_TIMEOUT_SECONDS = readPositiveNumberEnv(
	'PAGE_AGENT_EXECUTE_MAX_TIMEOUT_SECONDS',
	300
)

function resolveExecuteTimeoutSeconds(value) {
	const fallbackTimeoutSeconds = Math.min(
		EXECUTE_DEFAULT_TIMEOUT_SECONDS,
		EXECUTE_MAX_TIMEOUT_SECONDS
	)

	const requestedTimeoutSeconds = Number(value)

	if (!Number.isFinite(requestedTimeoutSeconds) || requestedTimeoutSeconds <= 0) {
		return fallbackTimeoutSeconds
	}

	return Math.min(requestedTimeoutSeconds, EXECUTE_MAX_TIMEOUT_SECONDS)
}

const HOST = process.env.PAGE_AGENT_BRIDGE_HOST || '0.0.0.0'
const PORT = Number(process.env.PAGE_AGENT_BRIDGE_PORT || 8787)
const BRIDGE_SERVICE_TOKEN =
	process.env.PAGE_AGENT_BRIDGE_SERVICE_TOKEN ||
	process.env.PAGE_AGENT_BRIDGE_TOKEN ||
	process.env.BRIDGE_TOKEN ||
	''

const RUNTIME_JWT_SECRET = process.env.PAGE_AGENT_RUNTIME_JWT_SECRET || ''
const RUNTIME_JWT_ISSUER =
	process.env.PAGE_AGENT_RUNTIME_JWT_ISSUER || 'page-agent-business-backend'
const RUNTIME_JWT_AUDIENCE = process.env.PAGE_AGENT_RUNTIME_JWT_AUDIENCE || 'page-agent-bridge'

const LLM_BASE_URL = trimTrailingSlash(process.env.LLM_BASE_URL || '')
const LLM_API_KEY = process.env.LLM_API_KEY || ''
const LLM_MODEL_NAME = process.env.LLM_MODEL_NAME || ''
const LLM_REQUEST_TIMEOUT_MS = Number(process.env.LLM_REQUEST_TIMEOUT_MS || 120000)

const LLM_PROVIDER = (process.env.LLM_PROVIDER || 'openai').toLowerCase()
const LLM_DISABLE_THINKING = (process.env.LLM_DISABLE_THINKING || 'false').toLowerCase() === 'true'
const LLM_TOOL_CHOICE = process.env.LLM_TOOL_CHOICE || 'preserve'

const STATIC_DIR = process.env.PAGE_AGENT_STATIC_DIR || path.join(__dirname, '../public')
const RUNTIME_FILE_NAME = process.env.PAGE_AGENT_RUNTIME_FILE_NAME || 'page-agent.demo.js'
const RUNTIME_ALIAS_FILE_NAME =
	process.env.PAGE_AGENT_RUNTIME_ALIAS_FILE_NAME || 'page-agent.runtime.js'
const STATIC_CACHE_SECONDS = Number(process.env.PAGE_AGENT_STATIC_CACHE_SECONDS || 0)

const app = express()

app.use(cors())
app.use(express.json({ limit: '4mb' }))

app.use(
	'/static',
	express.static(STATIC_DIR, {
		fallthrough: true,
		setHeaders: setStaticHeaders,
	})
)

app.get(`/static/${RUNTIME_ALIAS_FILE_NAME}`, (_req, res) => {
	const runtimeFilePath = path.join(STATIC_DIR, RUNTIME_FILE_NAME)

	if (!fs.existsSync(runtimeFilePath)) {
		res.status(404).json({
			success: false,
			error: `Runtime file not found: ${RUNTIME_FILE_NAME}`,
		})
		return
	}

	setStaticHeaders(res, runtimeFilePath)
	res.sendFile(runtimeFilePath)
})

const server = http.createServer(app)
const wss = new WebSocketServer({ server, path: '/ws' })

const sessions = new Map()
const pendingRequests = new Map()

function nowIso() {
	return new Date().toISOString()
}

function trimTrailingSlash(value) {
	return value.replace(/\/+$/, '')
}

function isWsOpen(ws) {
	return ws?.readyState === WebSocket.OPEN
}

function sendJson(ws, payload) {
	if (!isWsOpen(ws)) return false
	ws.send(JSON.stringify(payload))
	return true
}

function setStaticHeaders(res, filePath) {
	if (filePath.endsWith('.js')) {
		res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
	}

	if (STATIC_CACHE_SECONDS > 0) {
		res.setHeader('Cache-Control', `public, max-age=${STATIC_CACHE_SECONDS}`)
	} else {
		res.setHeader('Cache-Control', 'no-store')
	}
}

function normalizeError(error) {
	if (!error) return 'Unknown error'
	if (typeof error === 'string') return error
	if (error instanceof Error) return error.message

	try {
		return JSON.stringify(error)
	} catch {
		return String(error)
	}
}

function extractBearerToken(req) {
	const authHeader = req.headers.authorization || ''
	const match = authHeader.match(/^Bearer\s+(.+)$/i)
	return match?.[1] || ''
}

function verifyRuntimeJwt(token) {
	if (!RUNTIME_JWT_SECRET || !token) return null

	try {
		const claims = jwt.verify(token, RUNTIME_JWT_SECRET, {
			algorithms: ['HS256'],
			issuer: RUNTIME_JWT_ISSUER,
			audience: RUNTIME_JWT_AUDIENCE,
		})

		if (!claims || typeof claims !== 'object') return null
		return claims
	} catch {
		return null
	}
}

function normalizeScopes(claims) {
	const scope = claims?.scope || claims?.scopes || ''

	if (Array.isArray(scope)) {
		return scope.map(String)
	}

	if (typeof scope === 'string') {
		return scope.split(/\s+/).filter(Boolean)
	}

	return []
}

function hasScope(claims, requiredScope) {
	const scopes = normalizeScopes(claims)
	return scopes.includes('*') || scopes.includes(requiredScope)
}

function authenticateToken(token) {
	if (BRIDGE_SERVICE_TOKEN && token === BRIDGE_SERVICE_TOKEN) {
		return {
			type: 'service',
			claims: null,
		}
	}

	const claims = verifyRuntimeJwt(token)

	if (claims) {
		return {
			type: 'runtime',
			claims,
		}
	}

	return null
}

function runtimeSessionMatches(claims, sessionId) {
	return typeof claims?.sid === 'string' && claims.sid === sessionId
}

function requireServiceToken(req, res, next) {
	if (!BRIDGE_SERVICE_TOKEN && !RUNTIME_JWT_SECRET) {
		next()
		return
	}

	if (!BRIDGE_SERVICE_TOKEN) {
		res.status(500).json({
			success: false,
			error: 'PAGE_AGENT_BRIDGE_SERVICE_TOKEN is not configured',
		})
		return
	}

	const token = extractBearerToken(req)
	const auth = authenticateToken(token)

	if (auth?.type !== 'service') {
		res.status(401).json({
			success: false,
			error: 'Unauthorized bridge service request',
		})
		return
	}

	next()
}

function requireLlmProxyToken(req, res, next) {
	if (!BRIDGE_SERVICE_TOKEN && !RUNTIME_JWT_SECRET) {
		next()
		return
	}

	const token = extractBearerToken(req)
	const auth = authenticateToken(token)

	if (!auth) {
		res.status(401).json({
			error: {
				message: 'Unauthorized LLM proxy request',
				type: 'auth_error',
			},
		})
		return
	}

	if (auth.type === 'runtime' && !hasScope(auth.claims, 'page-agent:llm')) {
		res.status(403).json({
			error: {
				message: 'Runtime token does not have page-agent:llm scope',
				type: 'auth_error',
			},
		})
		return
	}

	next()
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

function assertLlmConfigured() {
	if (!LLM_BASE_URL) {
		throw new Error('LLM_BASE_URL is not configured')
	}

	if (!LLM_API_KEY) {
		throw new Error('LLM_API_KEY is not configured')
	}

	if (!LLM_MODEL_NAME) {
		throw new Error('LLM_MODEL_NAME is not configured')
	}
}

function normalizeChatCompletionRequest(body) {
	const requestBody = {
		...body,
		model: body?.model && body.model !== 'bridge-default' ? body.model : LLM_MODEL_NAME,
	}

	const providerIsDashScope = LLM_PROVIDER === 'dashscope' || LLM_BASE_URL.includes('dashscope')

	if (providerIsDashScope) {
		/**
		 * DashScope/Qwen OpenAI-compatible tool calling currently accepts
		 * tool_choice only as "auto" or "none".
		 *
		 * PageAgent may send:
		 *   tool_choice: "required"
		 * or:
		 *   tool_choice: { type: "function", function: { name: "AgentOutput" } }
		 *
		 * That causes:
		 *   InternalError.Algo.InvalidParameter
		 */
		if (
			requestBody.tool_choice &&
			requestBody.tool_choice !== 'auto' &&
			requestBody.tool_choice !== 'none'
		) {
			requestBody.tool_choice = LLM_TOOL_CHOICE === 'none' ? 'none' : 'auto'
		}

		if (!requestBody.tool_choice && Array.isArray(requestBody.tools)) {
			requestBody.tool_choice = LLM_TOOL_CHOICE === 'none' ? 'none' : 'auto'
		}

		/**
		 * Raw HTTP request equivalent of OpenAI SDK extra_body:
		 *   extra_body: { enable_thinking: false }
		 */
		if (LLM_DISABLE_THINKING) {
			requestBody.enable_thinking = false
		}
	}

	return requestBody
}

async function forwardChatCompletions(req, res) {
	let timeout

	try {
		assertLlmConfigured()

		const upstreamURL = `${LLM_BASE_URL}/chat/completions`
		const controller = new AbortController()

		timeout = setTimeout(() => {
			controller.abort()
		}, LLM_REQUEST_TIMEOUT_MS)

		const requestBody = normalizeChatCompletionRequest(req.body)
		// console.log('[bridge] llm proxy request:', {
		//             provider: LLM_PROVIDER,
		//             model: requestBody.model,
		//             tool_choice: requestBody.tool_choice,
		//             enable_thinking: requestBody.enable_thinking,
		//             tools: Array.isArray(requestBody.tools) ? requestBody.tools.length : 0,
		//             })

		const upstreamResponse = await fetch(upstreamURL, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${LLM_API_KEY}`,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify(requestBody),
			signal: controller.signal,
		})

		const text = await upstreamResponse.text()
		const contentType = upstreamResponse.headers.get('content-type') || 'application/json'

		res.status(upstreamResponse.status)
		res.setHeader('content-type', contentType)
		res.send(text)
	} catch (error) {
		res.status(502).json({
			error: {
				message: normalizeError(error),
				type: 'llm_proxy_error',
			},
		})
	} finally {
		if (timeout) {
			clearTimeout(timeout)
		}
	}
}

wss.on('connection', (ws, req) => {
	const url = new URL(req.url, `http://${req.headers.host}`)
	const sessionId = url.searchParams.get('session_id') || 'default'
	const token = url.searchParams.get('token') || ''

	if (BRIDGE_SERVICE_TOKEN || RUNTIME_JWT_SECRET) {
		const auth = authenticateToken(token)

		if (!auth) {
			sendJson(ws, {
				type: 'error',
				error: 'Unauthorized websocket connection',
			})
			ws.close(1008, 'Unauthorized websocket connection')
			return
		}

		if (auth.type === 'runtime') {
			if (!runtimeSessionMatches(auth.claims, sessionId)) {
				sendJson(ws, {
					type: 'error',
					error: 'Runtime token session does not match websocket session_id',
				})
				ws.close(1008, 'Runtime token session mismatch')
				return
			}

			if (!hasScope(auth.claims, 'page-agent:ws')) {
				sendJson(ws, {
					type: 'error',
					error: 'Runtime token does not have page-agent:ws scope',
				})
				ws.close(1008, 'Runtime token scope denied')
				return
			}
		}
	}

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
		} catch {
			console.warn('[bridge] invalid json from browser')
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
		console.warn(`[bridge] websocket error: session_id=${sessionId}`, normalizeError(error))
	})
})

app.get('/health', (_req, res) => {
	const runtimeFilePath = path.join(STATIC_DIR, RUNTIME_FILE_NAME)

	res.json({
		ok: true,
		service: 'page-agent-dify-bridge',

		sessions: sessions.size,
		pending_requests: pendingRequests.size,

		execute_default_timeout_seconds: EXECUTE_DEFAULT_TIMEOUT_SECONDS,
		execute_max_timeout_seconds: EXECUTE_MAX_TIMEOUT_SECONDS,

		llm_proxy_configured: Boolean(LLM_BASE_URL && LLM_API_KEY && LLM_MODEL_NAME),

		service_token_enabled: Boolean(BRIDGE_SERVICE_TOKEN),
		runtime_jwt_enabled: Boolean(RUNTIME_JWT_SECRET),
		token_enabled: Boolean(BRIDGE_SERVICE_TOKEN || RUNTIME_JWT_SECRET),

		static_runtime_configured: fs.existsSync(runtimeFilePath),
		static_runtime_url: `/static/${RUNTIME_FILE_NAME}`,
		static_runtime_alias_url: `/static/${RUNTIME_ALIAS_FILE_NAME}`,

		time: nowIso(),
	})
})

app.get('/api/llm/config', requireServiceToken, (_req, res) => {
	res.json({
		success: true,
		configured: Boolean(LLM_BASE_URL && LLM_API_KEY && LLM_MODEL_NAME),
		model: LLM_MODEL_NAME || null,
		base_url_configured: Boolean(LLM_BASE_URL),
		api_key_configured: Boolean(LLM_API_KEY),
	})
})

app.post('/v1/chat/completions', requireLlmProxyToken, forwardChatCompletions)

app.get('/api/page-agent/sessions', requireServiceToken, (_req, res) => {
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

app.post('/api/page-agent/execute', requireServiceToken, async (req, res) => {
	const {
		session_id: sessionId = 'default',
		instruction,
		risk_level: riskLevel = 'read_only',
		timeout_seconds: requestedTimeoutSeconds = EXECUTE_DEFAULT_TIMEOUT_SECONDS,
		return_history: returnHistory = false,
	} = req.body || {}

	const timeoutSeconds = resolveExecuteTimeoutSeconds(requestedTimeoutSeconds)

	if (!instruction || typeof instruction !== 'string') {
		res.status(400).json({
			success: false,
			code: 'MISSING_INSTRUCTION',
			error: 'Missing required field: instruction',
		})
		return
	}

	const session = sessions.get(sessionId)

	if (!session || !isWsOpen(session.ws)) {
		res.status(404).json({
			success: false,
			code: 'PAGE_AGENT_SESSION_NOT_CONNECTED',
			error: `No browser PageAgent session connected for session_id=${sessionId}`,
			session_id: sessionId,
			hint: 'Load PageAgent runtime with bridge=true and the same sessionId first.',
		})
		return
	}

	const requestId = crypto.randomUUID()
	const timeoutMs = timeoutSeconds * 1000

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
			code: 'PAGE_AGENT_SESSION_NOT_OPEN',
			error: `Browser PageAgent session is not open for session_id=${sessionId}`,
			session_id: sessionId,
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
		const errorText = normalizeError(error)

		// 关键：HTTP 请求超时后，也要通知浏览器端停止当前 PageAgent 任务。
		sendJson(session.ws, {
			type: 'cancel',
			request_id: requestId,
			session_id: sessionId,
			reason: errorText,
			created_at: nowIso(),
		})

		res.status(504).json({
			success: false,
			code: 'PAGE_AGENT_EXECUTE_FAILED',
			error: errorText,
			request_id: requestId,
			session_id: sessionId,
		})
	}
})

server.listen(PORT, HOST, () => {
	console.log(`[bridge] listening on http://${HOST}:${PORT}`)
	console.log(`[bridge] websocket endpoint: ws://${HOST}:${PORT}/ws`)
	console.log(`[bridge] llm proxy: ${LLM_BASE_URL ? 'configured' : 'not configured'}`)
	console.log(`[bridge] service token auth: ${BRIDGE_SERVICE_TOKEN ? 'enabled' : 'disabled'}`)
	console.log(`[bridge] runtime jwt auth: ${RUNTIME_JWT_SECRET ? 'enabled' : 'disabled'}`)
})
