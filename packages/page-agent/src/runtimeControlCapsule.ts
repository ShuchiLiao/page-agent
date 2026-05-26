import type { PageAgent } from './PageAgent'

export interface RuntimeControlCapsule {
	dispose: () => void
}

export interface RuntimeControlCapsuleOptions {
	agent: PageAgent
	uiStyle?: 'magic-girl' | 'plain'
	onStop?: () => void
}

const CAPSULE_ID = 'page-agent-runtime-control-capsule'

function getRunningText(uiStyle: RuntimeControlCapsuleOptions['uiStyle']) {
	return uiStyle === 'plain' ? 'AI执行中' : '魔法执行中'
}

function getCapsuleCss(uiStyle: RuntimeControlCapsuleOptions['uiStyle']) {
	const isPlain = uiStyle === 'plain'

	return `
		#${CAPSULE_ID} {
			position: fixed;
			right: 18px;
			bottom: 18px;
			z-index: 2147483647;
			display: none;
			align-items: center;
			gap: 8px;
			min-height: 34px;
			padding: 6px 7px 6px 12px;
			border-radius: 999px;
			border: 1px solid ${isPlain ? 'rgba(20,184,166,0.28)' : 'rgba(236,72,153,0.26)'};
			background: ${
				isPlain
					? 'linear-gradient(135deg, rgba(15,23,42,0.88), rgba(20,83,95,0.84))'
					: 'linear-gradient(135deg, rgba(76,29,149,0.86), rgba(190,24,93,0.78))'
			};
			box-shadow: 0 10px 28px rgba(15,23,42,0.24);
			backdrop-filter: blur(10px);
			-webkit-backdrop-filter: blur(10px);
			color: #fff;
			font-family:
				Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI",
				"Microsoft YaHei", sans-serif;
			font-size: 13px;
			font-weight: 600;
			line-height: 1;
			user-select: none;
		}

		#${CAPSULE_ID} .pa-runtime-dot {
			width: 7px;
			height: 7px;
			border-radius: 999px;
			background: ${isPlain ? '#5eead4' : '#f9a8d4'};
			box-shadow: 0 0 0 4px ${isPlain ? 'rgba(45,212,191,0.16)' : 'rgba(244,114,182,0.16)'};
			animation: pa-runtime-pulse 1.2s ease-in-out infinite;
			flex: 0 0 auto;
		}

		#${CAPSULE_ID} .pa-runtime-label {
			white-space: nowrap;
			letter-spacing: 0.01em;
		}

		#${CAPSULE_ID} .pa-runtime-stop {
			width: 22px;
			height: 22px;
			border-radius: 999px;
			border: 1px solid rgba(255,255,255,0.20);
			background: rgba(255,255,255,0.12);
			color: rgba(255,255,255,0.92);
			display: inline-flex;
			align-items: center;
			justify-content: center;
			font-size: 15px;
			font-weight: 700;
			line-height: 1;
			cursor: pointer;
			transition:
				background 0.16s ease,
				transform 0.16s ease,
				color 0.16s ease;
		}

		#${CAPSULE_ID} .pa-runtime-stop:hover {
			background: rgba(248,113,113,0.92);
			color: #fff;
			transform: scale(1.04);
		}

		#${CAPSULE_ID} .pa-runtime-stop:disabled {
			cursor: default;
			opacity: 0.58;
			transform: none;
		}

		@keyframes pa-runtime-pulse {
			0%, 100% { opacity: 0.55; transform: scale(0.92); }
			50% { opacity: 1; transform: scale(1); }
		}
	`
}

export function mountRuntimeControlCapsule(
	options: RuntimeControlCapsuleOptions
): RuntimeControlCapsule {
	document.getElementById(CAPSULE_ID)?.remove()

	const style = document.createElement('style')
	style.dataset.pageAgentRuntimeControl = 'true'
	style.textContent = getCapsuleCss(options.uiStyle)

	const root = document.createElement('div')
	root.id = CAPSULE_ID
	root.innerHTML = `
		<span class="pa-runtime-dot" aria-hidden="true"></span>
		<span class="pa-runtime-label"></span>
		<button class="pa-runtime-stop" type="button" title="终止执行" aria-label="终止 PageAgent 执行">×</button>
	`

	const label = root.querySelector<HTMLSpanElement>('.pa-runtime-label')
	const stopButton = root.querySelector<HTMLButtonElement>('.pa-runtime-stop')

	let stopping = false

	const render = () => {
		const running = options.agent.status === 'running'
		root.style.display = running ? 'flex' : 'none'

		if (label) {
			label.textContent = stopping ? '停止中' : getRunningText(options.uiStyle)
		}

		if (stopButton) {
			stopButton.disabled = stopping
		}
	}

	const handleStop = () => {
		if (stopping) return

		stopping = true
		render()

		if (options.onStop) {
			options.onStop()
		} else {
			options.agent.stop()
		}
	}

	const handleStatusChange = () => {
		if (options.agent.status !== 'running') {
			stopping = false
		}
		render()
	}

	stopButton?.addEventListener('click', handleStop)
	options.agent.addEventListener('statuschange', handleStatusChange)

	document.head.appendChild(style)
	document.body.appendChild(root)
	render()

	return {
		dispose() {
			stopButton?.removeEventListener('click', handleStop)
			options.agent.removeEventListener('statuschange', handleStatusChange)
			root.remove()
			style.remove()
		},
	}
}
