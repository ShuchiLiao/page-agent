;(function injectPageAgentRuntime() {
	if (window.__PAGE_AGENT_RUNTIME_INJECTED__) {
		console.warn('[PageAgent] runtime already injected.')
		console.log('[PageAgent] current sessionId:', window.__PAGE_AGENT_SESSION_ID__)
		return
	}

	const CONFIG = {
		// bridge HTTP 地址：用于加载静态 runtime 文件。
		bridgeHttpURL: 'http://127.0.0.1:8787',

		// bridge WebSocket 地址：runtime 会连接这个地址注册当前页面 session。
		bridgeURL: 'ws://127.0.0.1:8787/ws',

		// 当前页面 sessionId。
		// 本地演示可固定写死；生产建议由业务后端或业务前端生成。
		sessionId: `test-session-01`,
		// sessionId:
		// 	window.__PAGE_AGENT_SESSION_ID__ ||
		// 	`pa_local_${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`,

		// 如果配置了 PAGE_AGENT_RUNTIME_TOKEN，这里填 runtime token。
		// 如果没有配置 PAGE_AGENT_RUNTIME_TOKEN，这里填 PAGE_AGENT_BRIDGE_SERVICE_TOKEN。
		bridgeToken: 'replace-with-long-random-runtime-token',

		// 是否使用 bridge 的 LLM proxy。
		// true: PageAgent 调 http://127.0.0.1:8787/v1/chat/completions
		// false: PageAgent 直接调用下面的 llmBaseURL。
		useBridgeLLMProxy: true,

		// 当 useBridgeLLMProxy=false 时使用。
		// 要求这个地址兼容 OpenAI Chat Completions。
		llmBaseURL: 'http://llm-gateway.internal/v1',
		llmApiKey: 'replace-with-llm-gateway-runtime-token',
		llmModel: 'qwen-plus',

		// UI 参数。
		// uiStyle 可选：plain / magic-girl
		showPanel: false,
		uiStyle: 'plain',
		lang: 'zh-CN',
	}

	window.__PAGE_AGENT_RUNTIME_INJECTED__ = true
	window.__PAGE_AGENT_SESSION_ID__ = CONFIG.sessionId

	const params = new URLSearchParams({
		bridge: 'true',
		bridgeURL: CONFIG.bridgeURL,
		bridgeToken: CONFIG.bridgeToken,
		sessionId: CONFIG.sessionId,

		showPanel: String(CONFIG.showPanel),
		uiStyle: CONFIG.uiStyle,
		lang: CONFIG.lang,
	})

	if (CONFIG.useBridgeLLMProxy) {
		params.set('llmProxy', 'true')
		params.set('bridgeHttpURL', CONFIG.bridgeHttpURL)
		params.set('model', 'bridge-default')
	} else {
		params.set('llmProxy', 'false')
		params.set('baseURL', CONFIG.llmBaseURL)
		params.set('apiKey', CONFIG.llmApiKey)
		params.set('model', CONFIG.llmModel)
	}

	const script = document.createElement('script')
	script.src = `${CONFIG.bridgeHttpURL.replace(/\/+$/, '')}/static/page-agent.runtime.js?${params.toString()}`
	script.async = true
	script.dataset.pageAgentRuntime = 'true'

	script.onload = () => {
		console.log('[PageAgent] runtime loaded.')
		console.log('[PageAgent] sessionId:', CONFIG.sessionId)
		console.log('[PageAgent] bridgeURL:', CONFIG.bridgeURL)
		console.log(
			'[PageAgent] LLM mode:',
			CONFIG.useBridgeLLMProxy ? 'bridge proxy' : 'custom gateway'
		)
		console.log('[PageAgent] execute target:', `${CONFIG.bridgeHttpURL}/api/page-agent/execute`)
	}

	script.onerror = () => {
		console.error('[PageAgent] failed to load runtime:', script.src)
		window.__PAGE_AGENT_RUNTIME_INJECTED__ = false
		window.__PAGE_AGENT_SESSION_ID__ = undefined
	}

	document.head.appendChild(script)
})()
