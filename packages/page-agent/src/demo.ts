/**
 * IIFE demo entry - auto-initializes with built-in demo API for testing
 */
import { PageAgent, type PageAgentConfig } from './PageAgent'
import { connectDifyBridge } from './difyBridgeClient'
import { type RuntimeControlCapsule, mountRuntimeControlCapsule } from './runtimeControlCapsule'

declare global {
	interface Window {
		pageAgentBridge?: ReturnType<typeof connectDifyBridge>
		pageAgentRuntimeControl?: RuntimeControlCapsule
	}
}
const currentScript = document.currentScript as HTMLScriptElement | null
const currentScriptURL = currentScript?.src ? new URL(currentScript.src) : null
const autoInit = currentScriptURL?.searchParams.get('autoInit') !== 'false'

// Clean up existing instances to prevent multiple injections from bookmarklet
if (autoInit && window.pageAgent) {
	window.pageAgent.dispose()
}

// Mount to global window object
window.PageAgent = PageAgent

console.log(' page-agent.js loaded!')

const DEMO_MODEL = 'qwen3.5-plus'
const DEMO_BASE_URL = 'https://page-ag-testing-ohftxirgbn.cn-shanghai.fcapp.run'
const DEMO_API_KEY = 'NA'

function redactPageAgentConfig(config: PageAgentConfig) {
	return {
		...config,
		apiKey: config.apiKey ? '***' : config.apiKey,
	}
}

// in case document.x is not ready yet
if (autoInit) {
	setTimeout(() => {
		let config: PageAgentConfig
		let showPanel = true
		let showRuntimeControl = false
		let uiStyle: PageAgentConfig['uiStyle'] = 'magic-girl'
		let bridge = false
		let bridgeURL = 'ws://127.0.0.1:8787/ws'
		let bridgeToken = ''
		let sessionId = 'default'
		if (currentScriptURL) {
			const url = currentScriptURL

			bridge = url.searchParams.get('bridge') === 'true'
			bridgeURL = url.searchParams.get('bridgeURL') || bridgeURL
			bridgeToken = url.searchParams.get('bridgeToken') || bridgeToken
			sessionId = url.searchParams.get('sessionId') || sessionId

			const bridgeHttpURL = url.searchParams.get('bridgeHttpURL') || 'http://127.0.0.1:8787'

			const llmProxy = url.searchParams.get('llmProxy') === 'true'

			showPanel = ((url.searchParams.get('showPanel') as 'true' | 'false') || 'true') === 'true'
			showRuntimeControl = url.searchParams.has('showRuntimeControl')
				? url.searchParams.get('showRuntimeControl') !== 'false'
				: !showPanel

			uiStyle = url.searchParams.get('uiStyle') === 'plain' ? 'plain' : 'magic-girl'

			const model = url.searchParams.get('model') || (llmProxy ? 'bridge-default' : DEMO_MODEL)

			const baseURL = llmProxy
				? `${bridgeHttpURL.replace(/\/+$/, '')}/v1`
				: url.searchParams.get('baseURL') || DEMO_BASE_URL

			const apiKey = llmProxy ? bridgeToken || 'NA' : url.searchParams.get('apiKey') || DEMO_API_KEY

			const language = (url.searchParams.get('lang') as 'zh-CN' | 'en-US') || 'zh-CN'

			config = {
				model,
				baseURL,
				apiKey,
				language,
				showPanel,
				uiStyle,
			}
		} else {
			console.log(' page-agent.js no current script detected, using default demo config')

			config = {
				model: import.meta.env.LLM_MODEL_NAME ? import.meta.env.LLM_MODEL_NAME : DEMO_MODEL,
				baseURL: import.meta.env.LLM_BASE_URL ? import.meta.env.LLM_BASE_URL : DEMO_BASE_URL,
				apiKey: import.meta.env.LLM_API_KEY ? import.meta.env.LLM_API_KEY : DEMO_API_KEY,
				showPanel,
				uiStyle: 'magic-girl',
			}
		}

		// Create agent
		window.pageAgent = new PageAgent(config)
		window.pageAgentRuntimeControl?.dispose()

		if (showPanel) {
			window.pageAgent.panel?.show()
		}

		if (showRuntimeControl) {
			window.pageAgentRuntimeControl = mountRuntimeControlCapsule({
				agent: window.pageAgent,
				uiStyle,
				onStop: () => {
					const cancelledByBridge = window.pageAgentBridge?.cancelCurrentTask(
						'PageAgent execution cancelled by user'
					)

					if (!cancelledByBridge) {
						window.pageAgent?.stop()
					}
				},
			})
		}
		if (bridge) {
			window.pageAgentBridge?.disconnect()

			window.pageAgentBridge = connectDifyBridge({
				agent: window.pageAgent,
				bridgeURL,
				sessionId,
				token: bridgeToken,
			})

			console.log(' page-agent.js connected to Dify bridge:', {
				bridgeURL,
				sessionId,
			})
		}

		console.log(
			' page-agent.js initialized with config:',
			redactPageAgentConfig(window.pageAgent.config)
		)
	})
}
