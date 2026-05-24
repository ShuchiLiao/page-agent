export async function loadPageAgentRuntimeFromSession(options = {}) {
	const {
		sessionEndpoint = '/api/page-agent/session',
		uiStyle = 'plain',
		showPanel = false,
		lang = 'zh-CN',
		model = 'bridge-default',
		forceReload = false,
	} = options

	if (window.__PAGE_AGENT_RUNTIME_INJECTED__ && !forceReload) {
		console.warn('[PageAgent] runtime already injected.')
		return window.__PAGE_AGENT_SESSION_ID__
	}

	if (forceReload) {
		window.__PAGE_AGENT_RUNTIME_INJECTED__ = false
		window.__PAGE_AGENT_SESSION_ID__ = undefined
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

	if (!config?.success) {
		throw new Error(config?.error || 'Failed to create PageAgent session')
	}

	if (
		!config?.sessionId ||
		!config?.bridgeToken ||
		!config?.runtimeUrl ||
		!config?.bridgeURL ||
		!config?.bridgeHttpURL
	) {
		throw new Error('Invalid PageAgent session config from backend')
	}

	window.__PAGE_AGENT_RUNTIME_INJECTED__ = true
	window.__PAGE_AGENT_SESSION_ID__ = config.sessionId
	window.__PAGE_AGENT_SESSION_CONFIG__ = {
		...config,
		bridgeToken: '***',
	}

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
	script.dataset.pageAgentRuntime = 'true'

	const loadPromise = new Promise((resolve, reject) => {
		script.onload = () => {
			console.log('[PageAgent] runtime loaded.')
			console.log('[PageAgent] sessionId:', config.sessionId)
			resolve(config.sessionId)
		}

		script.onerror = () => {
			window.__PAGE_AGENT_RUNTIME_INJECTED__ = false
			window.__PAGE_AGENT_SESSION_ID__ = undefined
			reject(new Error(`Failed to load PageAgent runtime: ${config.runtimeUrl}`))
		}
	})

	document.head.appendChild(script)

	return loadPromise
}
