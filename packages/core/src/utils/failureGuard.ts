import type { BrowserState } from '@page-agent/page-controller'

function stableStringify(value: unknown): string {
	try {
		return JSON.stringify(value, (_key, val) => {
			if (val && typeof val === 'object' && !Array.isArray(val)) {
				return Object.keys(val)
					.sort()
					.reduce<Record<string, unknown>>((acc, key) => {
						acc[key] = (val as Record<string, unknown>)[key]
						return acc
					}, {})
			}
			return val
		})
	} catch {
		return String(value)
	}
}

function hashText(value: string): string {
	let hash = 0
	for (let i = 0; i < value.length; i++) {
		hash = (hash * 31 + value.charCodeAt(i)) | 0
	}
	return String(hash)
}

function normalizeFailureReason(output: unknown): string {
	const text = typeof output === 'string' ? output : stableStringify(output)

	return text.replace(/\s+/g, ' ').replace(/\d+ms/g, '<duration>').slice(0, 240)
}

function looksLikeFailure(output: unknown): boolean {
	const text = typeof output === 'string' ? output : stableStringify(output)

	return /❌|failed|failure|error|not found|cannot|unable|timeout|失败|无法|未找到|找不到/i.test(
		text
	)
}

function browserStateSignature(browserState: BrowserState): string {
	const compact = [
		browserState.url,
		browserState.title,
		browserState.header,
		browserState.content,
		browserState.footer,
	]
		.join('\n')
		.replace(/\[\d+\]/g, '[]')
		.replace(/\s+/g, ' ')
		.slice(0, 50000)

	return hashText(compact)
}

export class FailureGuard {
	private readonly maxSameFailedAction: number
	private readonly maxNoProgressSteps: number

	private repeatedFailures = new Map<string, number>()
	private lastBrowserSignature = ''
	private noProgressSteps = 0

	constructor(options?: { maxSameFailedAction?: number; maxNoProgressSteps?: number }) {
		this.maxSameFailedAction = options?.maxSameFailedAction ?? 3
		this.maxNoProgressSteps = options?.maxNoProgressSteps ?? 5
	}

	reset() {
		this.repeatedFailures.clear()
		this.lastBrowserSignature = ''
		this.noProgressSteps = 0
	}

	onObservation(browserState: BrowserState | null, step: number): string | null {
		if (!browserState) return null

		const signature = browserStateSignature(browserState)

		if (step > 0 && signature === this.lastBrowserSignature) {
			this.noProgressSteps += 1
		} else {
			this.noProgressSteps = 0
		}

		this.lastBrowserSignature = signature

		if (this.noProgressSteps >= this.maxNoProgressSteps) {
			return `No visible progress was detected for ${this.noProgressSteps} consecutive steps. Stop instead of repeating actions.`
		}

		return null
	}

	onAction(toolName: string, toolInput: unknown, output: unknown): string | null {
		if (toolName === 'done') return null
		if (!looksLikeFailure(output)) return null

		const reason = normalizeFailureReason(output)
		const key = `${toolName}::${stableStringify(toolInput)}::${reason}`
		const count = (this.repeatedFailures.get(key) ?? 0) + 1

		this.repeatedFailures.set(key, count)

		if (count >= this.maxSameFailedAction) {
			return `The same action failed ${count} times: ${toolName} ${stableStringify(
				toolInput
			)}. Last failure: ${reason}`
		}

		return null
	}
}
