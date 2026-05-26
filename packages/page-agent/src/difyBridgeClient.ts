import type { PageAgent } from './PageAgent'

export interface DifyBridgeClientOptions {
	agent: PageAgent
	bridgeURL: string
	sessionId: string
	token?: string
	reconnect?: boolean
	reconnectDelayMs?: number
}

export interface DifyBridgeClient {
	disconnect: () => void
	getSocket: () => WebSocket | undefined
	cancelCurrentTask: (reason?: string) => boolean
}

function normalizeError(error: unknown) {
	if (!error) return 'Unknown error'
	if (error instanceof Error) return error.message
	if (typeof error === 'string') return error

	try {
		return JSON.stringify(error)
	} catch {
		return 'Unable to serialize thrown error'
	}
}

function buildBridgeURL(bridgeURL: string, sessionId: string, token: string) {
	const url = new URL(bridgeURL)
	url.searchParams.set('session_id', sessionId)
	if (token) {
		url.searchParams.set('token', token)
	}
	return url.toString()
}

function redactBridgeURL(urlString: string) {
	try {
		const url = new URL(urlString)
		if (url.searchParams.has('token')) {
			url.searchParams.set('token', '***')
		}
		return url.toString()
	} catch {
		return urlString.replace(/([?&]token=)[^&]+/i, '$1***')
	}
}

function sendJson(ws: WebSocket | undefined, payload: unknown) {
	if (!ws || ws.readyState !== WebSocket.OPEN) return false
	ws.send(JSON.stringify(payload))
	return true
}

export function connectDifyBridge(options: DifyBridgeClientOptions): DifyBridgeClient {
	const {
		agent,
		bridgeURL,
		sessionId,
		token = '',
		reconnect = true,
		reconnectDelayMs = 1200,
	} = options

	let ws: WebSocket | undefined
	let manuallyClosed = false
	let running = false
	let reconnectTimer: number | undefined
	let activeRequestId: string | null = null
	const cancelledRequestIds = new Set<string>()

	const buildCancelledResult = (reason: string) => ({
		success: false,
		data: null,
		error: reason,
		code: 'PAGE_AGENT_EXECUTION_CANCELLED',
	})

	const releaseRequestState = (requestId: string | null) => {
		if (!requestId || activeRequestId === requestId) {
			running = false
			activeRequestId = null
		}
	}

	const cancelCurrentTask = (reason = 'PageAgent execution cancelled by user') => {
		const requestId = activeRequestId

		agent.stop()

		if (!requestId) return false

		cancelledRequestIds.add(requestId)
		releaseRequestState(requestId)

		return sendJson(ws, {
			type: 'cancelled',
			request_id: requestId,
			session_id: sessionId,
			reason,
			result: buildCancelledResult(reason),
		})
	}

	const cancelRequestFromBridge = (requestId?: string, reason = 'PageAgent task cancelled') => {
		const targetRequestId = requestId || activeRequestId

		if (!targetRequestId) {
			console.warn('[PageAgent bridge] cancel requested, but no active task exists:', reason)
			return
		}

		if (activeRequestId && targetRequestId !== activeRequestId) {
			console.warn('[PageAgent bridge] ignore cancel for non-active request:', targetRequestId)
			return
		}

		cancelledRequestIds.add(targetRequestId)

		console.warn('[PageAgent bridge] cancel current task:', reason)

		try {
			agent.stop()
		} finally {
			releaseRequestState(targetRequestId)

			sendJson(ws, {
				type: 'result',
				request_id: targetRequestId,
				result: buildCancelledResult(reason),
			})
		}
	}

	const connect = () => {
		const url = buildBridgeURL(bridgeURL, sessionId, token)

		ws = new WebSocket(url)

		ws.addEventListener('open', () => {
			const safeURL = redactBridgeURL(url)

			sendJson(ws, {
				type: 'log',
				session_id: sessionId,
				message: `PageAgent connected to Dify bridge: ${safeURL}`,
			})
			console.log('[PageAgent bridge] connected:', safeURL)
		})

		ws.addEventListener('message', async (event) => {
			let message: {
				type?: string
				request_id?: string
				instruction?: string
				timeout_seconds?: number
				risk_level?: string
				reason?: string
			}

			try {
				message = JSON.parse(String(event.data))
			} catch (error) {
				console.warn('[PageAgent bridge] invalid message:', event.data)
				return
			}

			if (message.type === 'cancel') {
				cancelRequestFromBridge(message.request_id, message.reason)
				return
			}

			if (message.type !== 'execute') return

			const requestId = message.request_id
			const instruction = message.instruction

			if (!requestId) {
				console.warn('[PageAgent bridge] missing request_id')
				return
			}

			if (!instruction) {
				sendJson(ws, {
					type: 'error',
					request_id: requestId,
					error: 'Missing instruction',
				})
				return
			}

			if (running) {
				sendJson(ws, {
					type: 'result',
					request_id: requestId,
					result: {
						success: false,
						data: null,
						error: 'AI is already running another task',
						active_request_id: activeRequestId,
					},
				})
				return
			}

			running = true
			activeRequestId = requestId

			try {
				console.log('[PageAgent bridge] executing:', instruction)
				const result = await agent.execute(instruction)

				if (!cancelledRequestIds.has(requestId)) {
					sendJson(ws, {
						type: 'result',
						request_id: requestId,
						result,
					})
				} else {
					console.warn(
						'[PageAgent bridge] task result ignored because request was cancelled:',
						requestId
					)
				}
			} catch (error) {
				if (!cancelledRequestIds.has(requestId)) {
					sendJson(ws, {
						type: 'result',
						request_id: requestId,
						result: {
							success: false,
							data: null,
							error: normalizeError(error),
						},
					})
				}
			} finally {
				if (activeRequestId === requestId) {
					running = false
					activeRequestId = null
				}

				cancelledRequestIds.delete(requestId)
			}
		})

		ws.addEventListener('close', () => {
			console.warn('[PageAgent bridge] disconnected')

			if (!manuallyClosed && reconnect) {
				reconnectTimer = window.setTimeout(connect, reconnectDelayMs)
			}
		})

		ws.addEventListener('error', (error) => {
			console.warn('[PageAgent bridge] websocket error:', error)
		})
	}

	connect()

	return {
		disconnect() {
			manuallyClosed = true
			if (reconnectTimer) {
				window.clearTimeout(reconnectTimer)
			}
			if (ws && ws.readyState === WebSocket.OPEN) {
				ws.close()
			}
		},
		getSocket() {
			return ws
		},
		cancelCurrentTask,
	}
}
