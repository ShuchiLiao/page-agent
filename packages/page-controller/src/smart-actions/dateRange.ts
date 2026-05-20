import {
	dispatchInputLikeEvents,
	includesText,
	isVisible,
	queryVisibleAll,
	setNativeInputValue,
	wait,
} from './dom'

function findInputByPlaceholder(placeholder?: string) {
	if (!placeholder) return null

	const input = queryVisibleAll(
		`input[placeholder*="${CSS.escape(placeholder)}"], textarea[placeholder*="${CSS.escape(placeholder)}"]`
	)[0]

	return input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? input : null
}

function findInputNearLabel(label?: string) {
	if (!label) return null

	const formItems = queryVisibleAll(
		'.el-form-item, .ant-form-item, .arco-form-item, .ivu-form-item, tr, .form-item, .search-item, div'
	)

	for (const item of formItems) {
		if (!includesText(item, label)) continue

		const input = item.querySelector('input, textarea')

		if (
			(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
			isVisible(input)
		) {
			return input
		}
	}

	return null
}

function findDateInputsByOrder() {
	const inputs = queryVisibleAll(
		[
			'input[placeholder*="开始"]',
			'input[placeholder*="起始"]',
			'input[placeholder*="start" i]',
			'input[placeholder*="结束"]',
			'input[placeholder*="终止"]',
			'input[placeholder*="end" i]',
			'.el-date-editor input',
			'.ant-picker input',
			'.arco-picker input',
		].join(',')
	)

	return inputs.filter(
		(input): input is HTMLInputElement => input instanceof HTMLInputElement && isVisible(input)
	)
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
	input.scrollIntoView({ block: 'center', inline: 'center' })
	input.focus({ preventScroll: true })

	setNativeInputValue(input, value)

	dispatchInputLikeEvents(input)
}

export async function setDateRange(options: {
	start: string
	end: string
	startLabel?: string
	endLabel?: string
	startPlaceholder?: string
	endPlaceholder?: string
}) {
	const startInput =
		findInputByPlaceholder(options.startPlaceholder) ||
		findInputNearLabel(options.startLabel) ||
		findInputByPlaceholder('开始') ||
		findInputByPlaceholder('起始') ||
		findInputByPlaceholder('start')

	const endInput =
		findInputByPlaceholder(options.endPlaceholder) ||
		findInputNearLabel(options.endLabel) ||
		findInputByPlaceholder('结束') ||
		findInputByPlaceholder('终止') ||
		findInputByPlaceholder('end')

	let actualStartInput = startInput
	let actualEndInput = endInput

	if (!actualStartInput || !actualEndInput || actualStartInput === actualEndInput) {
		const ordered = findDateInputsByOrder()

		if (ordered.length >= 2) {
			actualStartInput = ordered[0]
			actualEndInput = ordered[1]
		}
	}

	if (!actualStartInput) {
		throw new Error('Start date input not found')
	}

	if (!actualEndInput) {
		throw new Error('End date input not found')
	}

	if (actualStartInput === actualEndInput) {
		throw new Error('Start and end date inputs resolved to the same element')
	}

	setInputValue(actualStartInput, options.start)
	await wait(150)

	setInputValue(actualEndInput, options.end)
	await wait(250)

	return `✅ Set date range: ${options.start} ~ ${options.end}`
}
