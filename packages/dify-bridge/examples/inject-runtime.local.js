;(function injectPageAgentRuntime() {
	if (window.__PAGE_AGENT_RUNTIME_INJECTED__) {
		console.warn('[PageAgent] runtime already injected on this page.')
		return
	}

	const CONFIG = {
		bridgeHttpURL: 'http://127.0.0.1:8787',
		bridgeURL: 'ws://127.0.0.1:8787/ws',
		bridgeToken: 'change-this-token',

		// For local validation, keep this value stable so curl/Dify can target it.
		// In production, this should come from your business backend.
		sessionId:
			window.__PAGE_AGENT_SESSION_ID__ ||
			`pa_local_${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`,

		uiStyle: 'plain',
		showPanel: false,
		lang: 'zh-CN',
	}

	window.__PAGE_AGENT_RUNTIME_INJECTED__ = true
	window.__PAGE_AGENT_SESSION_ID__ = CONFIG.sessionId

	const script = document.createElement('script')
	const params = new URLSearchParams({
		bridge: 'true',
		bridgeURL: CONFIG.bridgeURL,
		bridgeToken: CONFIG.bridgeToken,
		sessionId: CONFIG.sessionId,
		bridgeHttpURL: CONFIG.bridgeHttpURL,
		llmProxy: 'true',
		showPanel: String(CONFIG.showPanel),
		uiStyle: CONFIG.uiStyle,
		lang: CONFIG.lang,

		// Keep this as bridge-default so runtime sends model=bridge-default,
		// and bridge replaces it with LLM_MODEL_NAME.
		model: 'bridge-default',
	})

	script.src = `${CONFIG.bridgeHttpURL.replace(/\/+$/, '')}/static/page-agent.demo.js?${params.toString()}`
	script.async = true

	script.onload = () => {
		console.log('[PageAgent] runtime loaded.')
		console.log('[PageAgent] sessionId:', CONFIG.sessionId)
		console.log('[PageAgent] execute target:', `${CONFIG.bridgeHttpURL}/api/page-agent/execute`)
	}

	script.onerror = () => {
		console.error('[PageAgent] failed to load runtime:', script.src)
		window.__PAGE_AGENT_RUNTIME_INJECTED__ = false
	}

	document.head.appendChild(script)
})()
