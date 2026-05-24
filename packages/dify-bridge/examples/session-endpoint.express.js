import cors from 'cors'
import express from 'express'
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'

const app = express()

// 模拟登录状态
const DEFAULT_ALLOWED_ORIGINS = [
	'http://36.212.222.133:8888',
	'http://127.0.0.1:8888',
	'http://localhost:8888',
]

const ALLOWED_ORIGINS = (
	process.env.PAGE_AGENT_SESSION_ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS.join(',')
)
	.split(',')
	.map((origin) => origin.trim())
	.filter(Boolean)

function isAllowedOrigin(origin) {
	// curl、server-to-server 请求通常没有 Origin，允许通过。
	if (!origin) return true

	return ALLOWED_ORIGINS.includes(origin)
}

app.use(
	cors({
		origin(origin, callback) {
			if (isAllowedOrigin(origin)) {
				callback(null, true)
				return
			}

			callback(new Error(`CORS origin denied: ${origin}`))
		},
		credentials: true,
		methods: ['GET', 'OPTIONS'],
		allowedHeaders: ['Content-Type', 'Accept', 'x-user-id'],
		maxAge: 600,
	})
)

//
const PORT = Number(process.env.PORT || 3000)

const RUNTIME_URL =
	process.env.PAGE_AGENT_RUNTIME_URL || 'http://127.0.0.1:8787/static/page-agent.runtime.js'

const BRIDGE_HTTP_URL = process.env.PAGE_AGENT_BRIDGE_HTTP_URL || 'http://127.0.0.1:8787'

const BRIDGE_WS_URL = process.env.PAGE_AGENT_BRIDGE_WS_URL || 'ws://127.0.0.1:8787/ws'

const RUNTIME_JWT_SECRET = process.env.PAGE_AGENT_RUNTIME_JWT_SECRET
const RUNTIME_JWT_ISSUER =
	process.env.PAGE_AGENT_RUNTIME_JWT_ISSUER || 'page-agent-business-backend'
const RUNTIME_JWT_AUDIENCE = process.env.PAGE_AGENT_RUNTIME_JWT_AUDIENCE || 'page-agent-bridge'

const RUNTIME_JWT_EXPIRES_IN = process.env.PAGE_AGENT_RUNTIME_JWT_EXPIRES_IN || '15m'

function getCurrentUserId(req) {
	// 本地验证：允许用 header 模拟当前登录用户。
	// 生产环境：这里必须替换成真实登录态，例如 req.user.id。
	return req.user?.id || req.headers['x-user-id'] || 'demo-user'
}

function createPageAgentSessionId(userId) {
	const safeUserId = String(userId).replace(/[^a-zA-Z0-9_-]/g, '_')
	return `pa_${safeUserId}_${crypto.randomUUID()}`
}

function createRuntimeToken({ userId, sessionId }) {
	if (!RUNTIME_JWT_SECRET) {
		throw new Error('PAGE_AGENT_RUNTIME_JWT_SECRET is not configured')
	}

	return jwt.sign(
		{
			sub: String(userId),
			sid: sessionId,
			scope: 'page-agent:ws page-agent:llm',
		},
		RUNTIME_JWT_SECRET,
		{
			algorithm: 'HS256',
			expiresIn: RUNTIME_JWT_EXPIRES_IN,
			issuer: RUNTIME_JWT_ISSUER,
			audience: RUNTIME_JWT_AUDIENCE,
		}
	)
}

app.get('/api/page-agent/session', (req, res) => {
	try {
		const userId = getCurrentUserId(req)
		const sessionId = createPageAgentSessionId(userId)
		const bridgeToken = createRuntimeToken({ userId, sessionId })

		res.json({
			success: true,
			runtimeUrl: RUNTIME_URL,
			bridgeHttpURL: BRIDGE_HTTP_URL,
			bridgeURL: BRIDGE_WS_URL,
			sessionId,
			bridgeToken,
			expiresInSeconds: 900,
		})
	} catch (error) {
		res.status(500).json({
			success: false,
			error: error instanceof Error ? error.message : String(error),
		})
	}
})

app.listen(PORT, '0.0.0.0', () => {
	console.log(`Example business backend listening on http://0.0.0.0:${PORT}`)
})
