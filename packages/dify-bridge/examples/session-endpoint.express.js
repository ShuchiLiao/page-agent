import express from 'express'
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'

const app = express()

const RUNTIME_URL =
	process.env.PAGE_AGENT_RUNTIME_URL ||
	'https://your-domain.com/page-agent-bridge/static/page-agent.runtime.js'

const BRIDGE_HTTP_URL =
	process.env.PAGE_AGENT_BRIDGE_HTTP_URL || 'https://your-domain.com/page-agent-bridge'

const BRIDGE_WS_URL =
	process.env.PAGE_AGENT_BRIDGE_WS_URL || 'wss://your-domain.com/page-agent-bridge/ws'

const RUNTIME_JWT_SECRET = process.env.PAGE_AGENT_RUNTIME_JWT_SECRET
const RUNTIME_JWT_ISSUER =
	process.env.PAGE_AGENT_RUNTIME_JWT_ISSUER || 'page-agent-business-backend'
const RUNTIME_JWT_AUDIENCE = process.env.PAGE_AGENT_RUNTIME_JWT_AUDIENCE || 'page-agent-bridge'

function getCurrentUserId(req) {
	// Replace this with your real login/session middleware.
	return req.user?.id || req.headers['x-user-id'] || 'demo-user'
}

app.get('/api/page-agent/session', (req, res) => {
	if (!RUNTIME_JWT_SECRET) {
		res.status(500).json({
			success: false,
			error: 'PAGE_AGENT_RUNTIME_JWT_SECRET is not configured',
		})
		return
	}

	const userId = String(getCurrentUserId(req))
	const sessionId = `pa_${userId}_${crypto.randomUUID()}`

	const bridgeToken = jwt.sign(
		{
			sub: userId,
			sid: sessionId,
			scope: 'page-agent:ws page-agent:llm',
		},
		RUNTIME_JWT_SECRET,
		{
			algorithm: 'HS256',
			expiresIn: '15m',
			issuer: RUNTIME_JWT_ISSUER,
			audience: RUNTIME_JWT_AUDIENCE,
		}
	)

	res.json({
		success: true,
		runtimeUrl: RUNTIME_URL,
		bridgeHttpURL: BRIDGE_HTTP_URL,
		bridgeURL: BRIDGE_WS_URL,
		sessionId,
		bridgeToken,
		expiresInSeconds: 900,
	})
})

app.listen(3000, () => {
	console.log('Example business backend listening on http://127.0.0.1:3000')
})
