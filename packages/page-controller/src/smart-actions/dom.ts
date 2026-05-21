export function isHTMLElement(value: unknown): value is HTMLElement {
	return value instanceof HTMLElement
}

export function textOf(element: Element | null | undefined) {
	return element?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

export function isVisible(element: Element) {
	if (!(element instanceof HTMLElement)) return false

	const style = window.getComputedStyle(element)
	const rect = element.getBoundingClientRect()

	return (
		style.display !== 'none' &&
		style.visibility !== 'hidden' &&
		Number(style.opacity) !== 0 &&
		rect.width > 0 &&
		rect.height > 0
	)
}

export async function wait(ms: number) {
	await new Promise((resolve) => window.setTimeout(resolve, ms))
}

export function normalizeText(value: string) {
	return value.replace(/\s+/g, ' ').trim().toLowerCase()
}

export function includesText(element: Element, text: string) {
	return normalizeText(textOf(element)).includes(normalizeText(text))
}

export function setNativeInputValue(
	element: HTMLInputElement | HTMLTextAreaElement,
	value: string
) {
	const prototype =
		element instanceof HTMLTextAreaElement
			? HTMLTextAreaElement.prototype
			: HTMLInputElement.prototype

	const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value')

	if (!descriptor?.set) {
		throw new Error('Native value setter not found')
	}

	descriptor.set.call(element, value)
}

export function dispatchInputLikeEvents(element: HTMLElement) {
	element.dispatchEvent(new Event('input', { bubbles: true }))
	element.dispatchEvent(new Event('change', { bubbles: true }))
	element.dispatchEvent(
		new KeyboardEvent('keydown', {
			bubbles: true,
			key: 'Enter',
			code: 'Enter',
		})
	)
	element.dispatchEvent(
		new KeyboardEvent('keyup', {
			bubbles: true,
			key: 'Enter',
			code: 'Enter',
		})
	)
	element.dispatchEvent(new Event('blur', { bubbles: true }))
}

export function queryVisibleAll(selector: string, root: ParentNode = document) {
	return Array.from(root.querySelectorAll(selector)).filter(isVisible)
}

export function getPopupRoots() {
	const selectors = [
		'.el-select-dropdown',
		'.el-tree-select__popper',
		'.el-popper',
		'.el-cascader__dropdown',
		'.ant-select-dropdown',
		'.ant-picker-dropdown',
		'.ant-cascader-dropdown',
		'.arco-select-popup',
		'.arco-picker-container',
		'.ivu-select-dropdown',
		'[role="listbox"]',
		'[role="tree"]',
		'[role="menu"]',
	]

	return selectors.flatMap((selector) => queryVisibleAll(selector))
}

export function clickAtCenter(element: HTMLElement) {
	element.scrollIntoView({ block: 'center', inline: 'center' })

	const rect = element.getBoundingClientRect()
	const clientX = rect.left + rect.width / 2
	const clientY = rect.top + rect.height / 2

	const pointerOptions: PointerEventInit = {
		bubbles: true,
		cancelable: true,
		clientX,
		clientY,
		pointerType: 'mouse',
	}

	const mouseOptions: MouseEventInit = {
		bubbles: true,
		cancelable: true,
		clientX,
		clientY,
		button: 0,
	}

	element.dispatchEvent(new PointerEvent('pointerover', pointerOptions))
	element.dispatchEvent(new MouseEvent('mouseover', mouseOptions))
	element.dispatchEvent(new PointerEvent('pointerdown', pointerOptions))
	element.dispatchEvent(new MouseEvent('mousedown', mouseOptions))
	element.focus({ preventScroll: true })
	element.dispatchEvent(new PointerEvent('pointerup', pointerOptions))
	element.dispatchEvent(new MouseEvent('mouseup', mouseOptions))
	element.click()
}

function isPageAgentOverlay(element: Element | null): element is HTMLElement {
	if (!(element instanceof HTMLElement)) return false

	const marker = `${element.id} ${element.getAttribute('class') ?? ''}`.toLowerCase()

	return marker.includes('page-agent') || marker.includes('runtime_simulator')
}

export function elementFromPointSafe(x: number, y: number): Element | null {
	const first = document.elementFromPoint(x, y)

	if (!isPageAgentOverlay(first)) {
		return first
	}

	const overlay = first
	const oldPointerEvents = overlay.style.pointerEvents
	overlay.style.pointerEvents = 'none'

	try {
		return document.elementFromPoint(x, y)
	} finally {
		overlay.style.pointerEvents = oldPointerEvents
	}
}

export function clickAtPoint(clientX: number, clientY: number) {
	const target = elementFromPointSafe(clientX, clientY)

	if (!(target instanceof Element)) {
		throw new Error(`No clickable element at point (${clientX}, ${clientY})`)
	}

	const pointerOptions: PointerEventInit = {
		bubbles: true,
		cancelable: true,
		clientX,
		clientY,
		pointerType: 'mouse',
	}

	const mouseOptions: MouseEventInit = {
		bubbles: true,
		cancelable: true,
		clientX,
		clientY,
		button: 0,
	}

	target.dispatchEvent(new PointerEvent('pointerover', pointerOptions))
	target.dispatchEvent(new MouseEvent('mouseover', mouseOptions))
	target.dispatchEvent(new PointerEvent('pointerdown', pointerOptions))
	target.dispatchEvent(new MouseEvent('mousedown', mouseOptions))

	if (target instanceof HTMLElement) {
		target.focus({ preventScroll: true })
	}

	target.dispatchEvent(new PointerEvent('pointerup', pointerOptions))
	target.dispatchEvent(new MouseEvent('mouseup', mouseOptions))
	target.dispatchEvent(new MouseEvent('click', mouseOptions))

	const clickable = target as Element & { click?: () => void }
	clickable.click?.()
}
