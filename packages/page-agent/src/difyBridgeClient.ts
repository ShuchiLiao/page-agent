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

type BridgeRiskLevel = 'low' | 'high'

function normalizeBridgeRiskLevel(value: unknown): BridgeRiskLevel | null {
	if (value === 'low' || value === 'high') {
		return value
	}
	return null
}

function buildHighRiskGuideOnlyInstruction(instruction: string) {
	return [
		'你正在高风险安全指导模式下工作。',
		'你可以导航到相关业务页面、定位相关菜单、定位相关记录或区域，并说明后续人工操作步骤。',
		'但是不要执行任何最终业务动作。',
		'严禁点击或触发：保存、提交、确认、删除、移除、清空、审批、启用、停用、重置、支付、派单、下发、发布、上传、导入、导出等按钮或动作。',
		'严禁输入会导致业务数据被修改、提交或删除的内容。',
		'到达相关页面或定位到相关区域后立即停止。',
		'停止后请用文字说明：当前位置、已定位到什么、下一步人工需要核对什么、哪些动作必须由人工完成。',
		'',
		`用户原始请求：${instruction}`,
	].join('\n')
}

function buildHighRiskNotice() {
	return [
		'该请求属于高风险操作，PageAgent 已进入“高风险安全指导模式”。',
		'本次只会尽量导引到相关页面或定位到相关区域，不会代替用户执行业务操作。',
		'请由有权限的人工用户核对目标对象、影响范围和页面提示后，手动完成保存、提交、删除、审批、启停等动作。',
	].join('\n')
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
			const riskLevel = normalizeBridgeRiskLevel(message.risk_level)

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

			if (!riskLevel) {
				sendJson(ws, {
					type: 'result',
					request_id: requestId,
					result: {
						success: false,
						data: null,
						error: 'Missing or invalid risk_level. Allowed values: low, high.',
						code: 'INVALID_RISK_LEVEL',
					},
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
				const isHighRisk = riskLevel === 'high'
				const effectiveInstruction = isHighRisk
					? buildHighRiskGuideOnlyInstruction(instruction)
					: instruction
				const resultCode = isHighRisk ? 'HIGH_RISK_MANUAL_OPERATION_REQUIRED' : null
				const riskNotice = isHighRisk ? buildHighRiskNotice() : ''
				const needManualOperation = isHighRisk

				console.log('[PageAgent bridge] executing:', {
					requestId,
					riskLevel,
					instruction: effectiveInstruction,
				})

				const result = await agent.execute(effectiveInstruction)

				if (!cancelledRequestIds.has(requestId)) {
					const dataParts: string[] = []

					if (riskNotice) {
						dataParts.push(riskNotice)
					}

					if (result.data) {
						dataParts.push(result.data)
					}

					const data = dataParts.length > 0 ? dataParts.join('\n\n') : result.data || null

					sendJson(ws, {
						type: 'result',
						request_id: requestId,
						result: {
							...result,
							success: result.success,
							data,
							code: resultCode,
							risk_level: riskLevel,
							need_manual_operation: needManualOperation,
						},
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
