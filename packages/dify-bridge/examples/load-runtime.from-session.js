export async function loadPageAgentRuntimeFromSession(options = {}) {
	const {
		sessionEndpoint = '/api/page-agent/session',
		uiStyle = 'plain',
		showPanel = false,
		lang = 'zh-CN',
		model = 'bridge-default',
	} = options

	if (window.__PAGE_AGENT_RUNTIME_INJECTED__) {
		console.warn('[PageAgent] runtime already injected.')
		return window.__PAGE_AGENT_SESSION_ID__
	}

	const response = await fetch(sessionEndpoint, {
		method: 'GET',
		credentials: 'include',
		headers: {
			Accept: 'application/json',
		},
	})

	if (!response.ok) {
		throw new Error(`Failed to create PageAgent session: HTTP ${response.status}`)
	}

	const config = await response.json()

	if (!config?.sessionId || !config?.bridgeToken || !config?.runtimeUrl) {
		throw new Error('Invalid PageAgent session config from backend')
	}

	window.__PAGE_AGENT_RUNTIME_INJECTED__ = true
	window.__PAGE_AGENT_SESSION_ID__ = config.sessionId

	const params = new URLSearchParams({
		bridge: 'true',
		bridgeURL: config.bridgeURL,
		bridgeToken: config.bridgeToken,
		sessionId: config.sessionId,
		bridgeHttpURL: config.bridgeHttpURL,
		llmProxy: 'true',
		showPanel: String(showPanel),
		uiStyle,
		lang,
		model,
	})

	const script = document.createElement('script')
	script.src = `${config.runtimeUrl}?${params.toString()}`
	script.async = true

	script.onerror = () => {
		window.__PAGE_AGENT_RUNTIME_INJECTED__ = false
		throw new Error(`Failed to load PageAgent runtime: ${script.src}`)
	}

	document.head.appendChild(script)

	console.log('[PageAgent] runtime loading with session:', config.sessionId)

	return config.sessionId
}
