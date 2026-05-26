;(function injectPageAgentRuntime() {
	if (window.__PAGE_AGENT_RUNTIME_INJECTED__) {
		console.warn('[PageAgent] runtime already injected.')
		console.log('[PageAgent] current sessionId:', window.__PAGE_AGENT_SESSION_ID__)
		return
	}

	const pageAgentConfig = {
		// Runtime script hosted by bridge.
		runtimeUrl: 'http://127.0.0.1:8787/static/page-agent.runtime.js',

		// Bridge connection.
		bridge: true,
		bridgeURL: 'ws://127.0.0.1:8787/ws',
		bridgeHttpURL: 'http://127.0.0.1:8787',
		bridgeToken: 'change-this-token',
		sessionId: 'test-session-01',

		// UI.
		showPanel: false,
		showRuntimeControl: true,
		uiStyle: 'plain', // "plain" or "magic-girl"
		language: 'zh-CN',

		// LLM through bridge proxy.
		llmProxy: true,
		model: 'bridge-default',
	}

	const scriptUrl = new URL(pageAgentConfig.runtimeUrl)

	scriptUrl.searchParams.set('bridge', String(pageAgentConfig.bridge))
	scriptUrl.searchParams.set('bridgeURL', pageAgentConfig.bridgeURL)
	scriptUrl.searchParams.set('bridgeHttpURL', pageAgentConfig.bridgeHttpURL)
	scriptUrl.searchParams.set('bridgeToken', pageAgentConfig.bridgeToken)
	scriptUrl.searchParams.set('sessionId', pageAgentConfig.sessionId)
	scriptUrl.searchParams.set('llmProxy', String(pageAgentConfig.llmProxy))
	scriptUrl.searchParams.set('model', pageAgentConfig.model)
	scriptUrl.searchParams.set('showPanel', String(pageAgentConfig.showPanel))
	scriptUrl.searchParams.set('showRuntimeControl', String(pageAgentConfig.showRuntimeControl))
	scriptUrl.searchParams.set('uiStyle', pageAgentConfig.uiStyle)
	scriptUrl.searchParams.set('lang', pageAgentConfig.language)

	window.__PAGE_AGENT_RUNTIME_INJECTED__ = true
	window.__PAGE_AGENT_SESSION_ID__ = pageAgentConfig.sessionId

	const script = document.createElement('script')
	script.src = scriptUrl.toString()
	script.crossOrigin = 'anonymous'

	script.onload = () => {
		console.log('[PageAgent] runtime loaded:', scriptUrl.toString())
		console.log('[PageAgent] sessionId:', pageAgentConfig.sessionId)
	}

	script.onerror = () => {
		window.__PAGE_AGENT_RUNTIME_INJECTED__ = false
		console.error('[PageAgent] failed to load runtime:', scriptUrl.toString())
	}

	document.head.appendChild(script)
})()
