import {
	clickAtCenter,
	elementFromPointSafe,
	getPopupRoots,
	includesText,
	isHTMLElement,
	isVisible,
	normalizeText,
	queryVisibleAll,
	textOf,
	wait,
} from './dom'

const CONTROL_SELECTORS = [
	'.el-select',
	'.el-tree-select',
	'.el-cascader',
	'.el-date-editor',
	'.ant-select',
	'.ant-tree-select',
	'.ant-cascader-picker',
	'.arco-select',
	'.arco-tree-select',
	'.ivu-select',
	'[role="combobox"]',
	'[aria-haspopup="listbox"]',
	'[aria-haspopup="tree"]',
	'[class*="select"]',
	'[class*="dropdown"]',
].join(',')

const ARROW_SELECTORS = [
	'.el-input__suffix',
	'.el-select__caret',
	'.el-input__suffix-inner',
	'.ant-select-arrow',
	'.ant-cascader-picker-arrow',
	'.arco-select-suffix',
	'.ivu-select-arrow',
	'[class*="arrow"]',
	'[class*="caret"]',
	'[class*="suffix"]',
	'[aria-label*="open" i]',
	'[aria-label*="expand" i]',
].join(',')

const TREE_NODE_SELECTORS = [
	'.el-tree-node',
	'.el-tree-node__content',
	'.ant-tree-treenode',
	'.ant-select-tree-treenode',
	'.arco-tree-node',
	'.ivu-tree-children li',
	'.n-tree-node',
	'.n-tree-node-content',
	'.rc-tree-treenode',
	'[role="treeitem"]',
	'[role="option"]',
	'li',
].join(',')

const CHECKBOX_SELECTORS = [
	'input[type="checkbox"]',
	'.el-checkbox',
	'.el-checkbox__input',
	'.ant-checkbox',
	'.arco-checkbox',
	'.ivu-checkbox',
	'[role="checkbox"]',
].join(',')

const TEXT_CANDIDATE_SELECTORS = [
	'[role="treeitem"]',
	'[role="option"]',
	'.el-tree-node__label',
	'.ant-tree-title',
	'.ant-select-tree-title',
	'.arco-tree-node-title',
	'.ivu-tree-title',
	'[class*="label"]',
	'[class*="title"]',
	'span',
	'li',
	'div',
].join(',')

const TREE_DEBUG_QUERY_PARAM = 'pageAgentTreeDebug'
const TREE_DEBUG_STORAGE_KEY = 'PAGE_AGENT_TREE_DEBUG'

function isTreeDebugEnabled() {
	try {
		const params = new URLSearchParams(window.location.search)

		return (
			params.get(TREE_DEBUG_QUERY_PARAM) === 'true' ||
			window.localStorage.getItem(TREE_DEBUG_STORAGE_KEY) === 'true'
		)
	} catch {
		return false
	}
}

function treeDebugLog(message: string, payload?: unknown) {
	if (!isTreeDebugEnabled()) return

	if (payload === undefined) {
		console.log(message)
		return
	}

	console.log(message, payload)
}

function escapeCss(value: string) {
	return CSS.escape(value)
}

function getElementArea(element: Element) {
	const rect = element.getBoundingClientRect()
	return rect.width * rect.height
}

function uniqueElements(elements: HTMLElement[]) {
	return Array.from(new Set(elements))
}

function getSearchRoots() {
	const popupRoots = getPopupRoots()

	const extraRoots = queryVisibleAll(
		[
			'.el-popper',
			'.el-select-dropdown',
			'.el-tree-select__popper',
			'.el-tree',
			'.ant-select-dropdown',
			'.ant-tree',
			'.n-base-select-menu',
			'.n-tree',
			'.rc-tree',
			'[class*="popper"]',
			'[class*="dropdown"]',
			'[class*="tree"]',
			'[role="tree"]',
			'[role="listbox"]',
			'[role="menu"]',
		].join(',')
	)

	const floatingRoots = Array.from(document.body.children).filter((element) => {
		if (!(element instanceof HTMLElement)) return false
		if (!isVisible(element)) return false

		const style = window.getComputedStyle(element)
		const zIndex = Number(style.zIndex)
		const rect = element.getBoundingClientRect()

		return (
			['absolute', 'fixed'].includes(style.position) &&
			rect.width > 40 &&
			rect.height > 20 &&
			(!Number.isNaN(zIndex) ? zIndex >= 10 : true)
		)
	}) as HTMLElement[]

	const roots = uniqueElements([
		...(popupRoots as HTMLElement[]),
		...(extraRoots as HTMLElement[]),
		...floatingRoots,
	])

	return roots.length > 0 ? roots : [document.body]
}

function findBestVisibleTextElement(text: string) {
	const roots = getSearchRoots()
	const target = normalizeText(text)
	const candidates: HTMLElement[] = []

	for (const root of roots) {
		const elements = Array.from(root.querySelectorAll(TEXT_CANDIDATE_SELECTORS))

		for (const element of elements) {
			if (!isHTMLElement(element)) continue
			if (!isVisible(element)) continue

			const value = normalizeText(textOf(element))
			if (!value) continue

			if (value === target || value.includes(target)) {
				candidates.push(element)
			}
		}
	}

	if (candidates.length === 0) return null

	candidates.sort((a, b) => {
		const aText = normalizeText(textOf(a))
		const bText = normalizeText(textOf(b))

		const aExact = aText === target ? 0 : 1
		const bExact = bText === target ? 0 : 1

		if (aExact !== bExact) return aExact - bExact

		const aTagScore = a.tagName === 'SPAN' ? 0 : a.tagName === 'LI' ? 1 : 2
		const bTagScore = b.tagName === 'SPAN' ? 0 : b.tagName === 'LI' ? 1 : 2

		if (aTagScore !== bTagScore) return aTagScore - bTagScore

		return getElementArea(a) - getElementArea(b)
	})

	return candidates[0]
}

function findClickableNodeFromTextElement(textElement: HTMLElement) {
	const node =
		textElement.closest(TREE_NODE_SELECTORS) ||
		textElement.closest(
			[
				'[class*="tree-node"]',
				'[class*="treenode"]',
				'[class*="node-content"]',
				'[class*="option"]',
				'[class*="item"]',
				'[role="treeitem"]',
				'[role="option"]',
				'li',
			].join(',')
		)

	if (node instanceof HTMLElement && isVisible(node)) {
		return node
	}

	return textElement
}

function findControlByText(options: { label?: string; placeholder?: string; text?: string }) {
	const { label, placeholder, text } = options

	if (placeholder) {
		const input = queryVisibleAll(
			`input[placeholder*="${escapeCss(placeholder)}"], textarea[placeholder*="${escapeCss(placeholder)}"]`
		)[0]

		if (input instanceof HTMLElement) {
			return (input.closest(CONTROL_SELECTORS) as HTMLElement | null) || input
		}
	}

	const searchText = label || text

	if (searchText) {
		const directControl = queryVisibleAll(CONTROL_SELECTORS).find((control) =>
			includesText(control, searchText)
		)

		if (directControl instanceof HTMLElement) {
			return directControl
		}

		const labelElement = findBestVisibleTextElement(searchText)

		if (labelElement) {
			const formContainer =
				labelElement.closest(
					'.el-form-item, .ant-form-item, .arco-form-item, .ivu-form-item, .form-item, .search-item, tr, td'
				) || labelElement.parentElement

			const nearbyControl = formContainer?.querySelector(
				`${CONTROL_SELECTORS}, input, textarea, [role="combobox"]`
			)

			if (nearbyControl instanceof HTMLElement && isVisible(nearbyControl)) {
				return nearbyControl
			}
		}
	}

	return null
}

function findArrowOrTrigger(control: HTMLElement) {
	const arrow = control.querySelector(ARROW_SELECTORS)

	if (arrow instanceof HTMLElement && isVisible(arrow)) {
		return arrow
	}

	const input = control.querySelector('input, textarea, [role="combobox"]')

	if (input instanceof HTMLElement && isVisible(input)) {
		const rect = input.getBoundingClientRect()
		const elementAtRight = document.elementFromPoint(rect.right - 10, rect.top + rect.height / 2)

		if (elementAtRight instanceof HTMLElement && isVisible(elementAtRight)) {
			return elementAtRight
		}

		return input
	}

	return control
}

function findPopupNodeByText(text: string) {
	const textElement = findBestVisibleTextElement(text)

	if (!textElement) return null

	const node = findClickableNodeFromTextElement(textElement)

	return {
		textElement,
		node,
	}
}

export async function openCustomDropdown(options: {
	element?: HTMLElement
	label?: string
	placeholder?: string
	text?: string
}) {
	const control =
		options.element ||
		findControlByText({
			label: options.label,
			placeholder: options.placeholder,
			text: options.text,
		})

	if (!control) {
		throw new Error(
			`Custom dropdown control not found. label=${options.label ?? ''}, placeholder=${options.placeholder ?? ''}, text=${options.text ?? ''}`
		)
	}

	const trigger = findArrowOrTrigger(control)

	clickAtCenter(trigger)
	await wait(300)

	return `✅ Opened custom dropdown: ${textOf(control) || options.label || options.placeholder || options.text || 'unknown'}`
}

function getVisibleAntTreeDropdowns() {
	return queryVisibleAll(
		['.ant-select-dropdown:not(.ant-select-dropdown-hidden)', '.ant-select-tree', '.ant-tree'].join(
			','
		)
	).filter((element): element is HTMLElement => element instanceof HTMLElement)
}

function getTreeTextSignature() {
	return getVisibleAntTreeDropdowns()
		.flatMap((root) => Array.from(root.querySelectorAll('.ant-select-tree-title, .ant-tree-title')))
		.filter(
			(element): element is HTMLElement => element instanceof HTMLElement && isVisible(element)
		)
		.map((element) => normalizeText(textOf(element)))
		.filter(Boolean)
		.join('|')
}

function findAntTreeNodeByExactTitle(text: string): {
	node: HTMLElement
	title: HTMLElement
	switcher: HTMLElement
} | null {
	const target = normalizeText(text)
	const roots = getVisibleAntTreeDropdowns()

	for (const root of roots) {
		const titles = Array.from(root.querySelectorAll('.ant-select-tree-title, .ant-tree-title'))

		for (const titleElement of titles) {
			if (!(titleElement instanceof HTMLElement)) continue
			if (!isVisible(titleElement)) continue

			const titleText = normalizeText(textOf(titleElement))
			if (titleText !== target) continue

			const node = titleElement.closest('.ant-select-tree-treenode, .ant-tree-treenode')

			if (!(node instanceof HTMLElement)) continue
			if (!isVisible(node)) continue

			const switcher = Array.from(node.children).find((child) => {
				if (!(child instanceof HTMLElement)) return false

				const className = child.getAttribute('class') ?? ''

				return (
					(className.includes('ant-select-tree-switcher') ||
						className.includes('ant-tree-switcher')) &&
					!className.includes('noop') &&
					isVisible(child)
				)
			})

			if (!(switcher instanceof HTMLElement)) {
				throw new Error(`Tree node found but direct switcher not found: ${text}`)
			}

			return {
				node,
				title: titleElement,
				switcher,
			}
		}
	}

	return null
}

function isAntSwitcherClosed(switcher: HTMLElement) {
	const className = switcher.getAttribute('class') ?? ''

	if (className.includes('switcher_open')) return false
	if (className.includes('switcher_close')) return true

	const node = switcher.closest('.ant-select-tree-treenode, .ant-tree-treenode')

	if (node instanceof HTMLElement) {
		return node.getAttribute('aria-expanded') !== 'true'
	}

	return true
}

function getVisibleCollapsedAntSwitchers(tried: Set<HTMLElement>) {
	const roots = getVisibleAntTreeDropdowns()
	const switchers: HTMLElement[] = []

	for (const root of roots) {
		const nodes = Array.from(root.querySelectorAll('.ant-select-tree-treenode, .ant-tree-treenode'))

		for (const node of nodes) {
			if (!(node instanceof HTMLElement)) continue
			if (!isVisible(node)) continue

			const switcher = Array.from(node.children).find((child) => {
				if (!(child instanceof HTMLElement)) return false

				const className = child.getAttribute('class') ?? ''

				return (
					(className.includes('ant-select-tree-switcher') ||
						className.includes('ant-tree-switcher')) &&
					!className.includes('noop') &&
					isVisible(child)
				)
			})

			if (!(switcher instanceof HTMLElement)) continue
			if (tried.has(switcher)) continue
			if (!isAntSwitcherClosed(switcher)) continue

			switchers.push(switcher)
		}
	}

	return switchers.sort((a, b) => {
		const ar = a.getBoundingClientRect()
		const br = b.getBoundingClientRect()

		if (ar.top !== br.top) return ar.top - br.top
		return ar.left - br.left
	})
}

function drawClickDot(x: number, y: number, label: string) {
	if (!isTreeDebugEnabled()) return
	const dot = document.createElement('div')

	dot.textContent = ''
	dot.title = label
	dot.style.position = 'fixed'
	dot.style.left = `${x - 6}px`
	dot.style.top = `${y - 6}px`
	dot.style.width = '12px'
	dot.style.height = '12px'
	dot.style.borderRadius = '999px'
	dot.style.background = 'red'
	dot.style.boxShadow = '0 0 0 4px rgba(255,0,0,0.25)'
	dot.style.zIndex = '2147483647'
	dot.style.pointerEvents = 'none'

	document.body.appendChild(dot)

	window.setTimeout(() => {
		dot.remove()
	}, 1500)
}

function dispatchMouseSequence(target: Element, x: number, y: number) {
	const pointerOptions: PointerEventInit = {
		bubbles: true,
		cancelable: true,
		clientX: x,
		clientY: y,
		pointerType: 'mouse',
		button: 0,
	}

	const mouseOptions: MouseEventInit = {
		bubbles: true,
		cancelable: true,
		clientX: x,
		clientY: y,
		button: 0,
	}

	target.dispatchEvent(new PointerEvent('pointerover', pointerOptions))
	target.dispatchEvent(new MouseEvent('mouseover', mouseOptions))
	target.dispatchEvent(new PointerEvent('pointerenter', pointerOptions))
	target.dispatchEvent(new MouseEvent('mouseenter', mouseOptions))
	target.dispatchEvent(new PointerEvent('pointerdown', pointerOptions))
	target.dispatchEvent(new MouseEvent('mousedown', mouseOptions))
	target.dispatchEvent(new PointerEvent('pointerup', pointerOptions))
	target.dispatchEvent(new MouseEvent('mouseup', mouseOptions))
	target.dispatchEvent(new MouseEvent('click', mouseOptions))

	const clickable = target as Element & { click?: () => void }
	clickable.click?.()
}

function clickAntSwitcher(switcher: HTMLElement, label: string) {
	switcher.scrollIntoView({ block: 'center', inline: 'nearest' })

	const rect = switcher.getBoundingClientRect()

	if (rect.width <= 0 || rect.height <= 0) {
		throw new Error(`Switcher has invalid rect: ${label}`)
	}

	const x = rect.left + rect.width / 2
	const y = rect.top + rect.height / 2

	drawClickDot(x, y, label)

	const pointTarget = elementFromPointSafe(x, y)

	treeDebugLog('[PageAgent tree] click Ant switcher', {
		label,
		x,
		y,
		switcherClass: switcher.getAttribute('class'),
		pointTarget,
		pointTargetClass: pointTarget instanceof Element ? pointTarget.getAttribute('class') : null,
	})

	if (pointTarget instanceof Element) {
		dispatchMouseSequence(pointTarget, x, y)
	}

	if (pointTarget !== switcher) {
		dispatchMouseSequence(switcher, x, y)
	}
}

async function expandOneVisibleCollapsedAntNode(tried: Set<HTMLElement>) {
	const switchers = getVisibleCollapsedAntSwitchers(tried)

	if (switchers.length === 0) return false

	const switcher = switchers[0]
	tried.add(switcher)

	clickAntSwitcher(switcher, 'auto-expand-visible-switcher')
	await wait(700)

	return true
}

export async function expandTreeNode(text: string) {
	let found = findAntTreeNodeByExactTitle(text)
	const triedAutoSwitchers = new Set<HTMLElement>()

	// 如果目标节点当前不可见，就先点击当前可见的折叠箭头，让树展开一层。
	for (let i = 0; !found && i < 8; i += 1) {
		const expanded = await expandOneVisibleCollapsedAntNode(triedAutoSwitchers)

		if (!expanded) break

		found = findAntTreeNodeByExactTitle(text)
	}

	if (!found) {
		throw new Error(`Ant tree node not found after expanding visible switchers: ${text}`)
	}

	const before = getTreeTextSignature()
	const expandedBefore = found.node.getAttribute('aria-expanded')

	if (expandedBefore === 'true') {
		return `✅ Ant tree node already expanded: ${text}`
	}

	clickAntSwitcher(found.switcher, text)
	await wait(700)

	const after = getTreeTextSignature()
	const expandedAfter = found.node.getAttribute('aria-expanded')

	if (expandedAfter === 'true' || after !== before) {
		return `✅ Expanded Ant tree node by switcher: ${text}`
	}

	throw new Error(
		`Clicked Ant tree switcher but no expansion was detected: ${text}. Check the red dot position and console log [PageAgent tree].`
	)
}

export async function selectTreeOption(options: { text: string; multiple?: boolean }) {
	const found = findPopupNodeByText(options.text)

	if (!found) {
		throw new Error(`Tree option not found: ${options.text}`)
	}

	const { node, textElement } = found

	const checkbox = node.querySelector(CHECKBOX_SELECTORS)

	if (options.multiple && checkbox instanceof HTMLElement && isVisible(checkbox)) {
		clickAtCenter(checkbox)
		await wait(300)
		return `✅ Selected tree option checkbox: ${options.text}`
	}

	// 单选时，优先点击最精确的文本元素，而不是大容器。
	// 你日志里能直接点 [71]<span>1F</span>，所以这里应该点 textElement。
	clickAtCenter(textElement)
	await wait(450)

	return `✅ Selected tree option: ${options.text}. If the dropdown closed after this action, treat the selection as completed.`
}
