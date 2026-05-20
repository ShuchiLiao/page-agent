import {
	clickAtCenter,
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
	'.ant-tree-treenode',
	'.ant-select-tree-treenode',
	'.arco-tree-node',
	'.ivu-tree-children li',
	'[role="treeitem"]',
	'[role="option"]',
	'li',
].join(',')

const TREE_EXPANDER_SELECTORS = [
	'.el-tree-node__expand-icon',
	'.ant-tree-switcher',
	'.ant-select-tree-switcher',
	'.arco-tree-node-switcher',
	'.ivu-tree-arrow',
	'[aria-label*="expand" i]',
	'[class*="switcher"]',
	'[class*="expand"]',
	'[class*="arrow"]',
	'[class*="caret"]',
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

function escapeCss(value: string) {
	return CSS.escape(value)
}

function getElementArea(element: Element) {
	const rect = element.getBoundingClientRect()
	return rect.width * rect.height
}

function getSearchRoots() {
	const popupRoots = getPopupRoots()

	// 如果没有识别到 popup root，退回到 body。
	// 你们当前页面就是这种情况：PageAgent 能看到 span[65]/[69]/[71]，
	// 但我们的 popup selector 没命中实际容器。
	if (popupRoots.length === 0) {
		return [document.body]
	}

	return popupRoots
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
			'[class*="tree-node"], [class*="treenode"], [class*="option"], [class*="item"], li, [role="treeitem"], [role="option"]'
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

export async function expandTreeNode(text: string) {
	const found = findPopupNodeByText(text)

	if (!found) {
		throw new Error(`Tree node not found: ${text}`)
	}

	const { node, textElement } = found

	const expander = node.querySelector(TREE_EXPANDER_SELECTORS)

	if (expander instanceof HTMLElement && isVisible(expander)) {
		clickAtCenter(expander)
		await wait(300)
		return `✅ Expanded tree node by expander: ${text}`
	}

	// 关键：如果文本已经可见，但找不到左侧三角，不要返回失败。
	// 很多业务树节点在已展开状态下没有可点击 expander，或者 expander class 不是通用 selector。
	// 返回 success 可以防止模型卡在反复展开同一个节点。
	if (textElement && isVisible(textElement)) {
		return `✅ Tree node is visible and no expander was found; treat as already expanded: ${text}`
	}

	throw new Error(`Tree node found but not expandable: ${text}`)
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
