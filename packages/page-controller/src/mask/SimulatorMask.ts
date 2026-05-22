import styles from './SimulatorMask.module.css'
import cursorStyles from './cursor.module.css'

export type SimulatorMaskStyle = 'magic-girl' | 'plain'

export interface SimulatorMaskOptions {
	uiStyle?: SimulatorMaskStyle
}

function normalizeUiStyle(uiStyle?: SimulatorMaskStyle): SimulatorMaskStyle {
	return uiStyle === 'plain' ? 'plain' : 'magic-girl'
}

const BLOCKED_EVENTS = [
	'click',
	'mousedown',
	'mouseup',
	'mousemove',
	'wheel',
	'keydown',
	'keyup',
] as const

export class SimulatorMask extends EventTarget {
	shown = false
	wrapper = document.createElement('div')

	#disposed = false
	#cursor = document.createElement('div')
	#uiStyle: SimulatorMaskStyle
	#currentCursorX = 0
	#currentCursorY = 0
	#targetCursorX = 0
	#targetCursorY = 0
	#rafId = 0

	constructor(options: SimulatorMaskOptions = {}) {
		super()

		this.#uiStyle = normalizeUiStyle(options.uiStyle)

		this.wrapper.id = 'page-agent-runtime_simulator-mask'
		this.wrapper.className = [
			styles.wrapper,
			this.#uiStyle === 'plain' ? styles.plainStyle : styles.magicGirlStyle,
		].join(' ')
		this.wrapper.dataset.pageAgentUiStyle = this.#uiStyle

		this.wrapper.setAttribute('data-browser-use-ignore', 'true')
		this.wrapper.setAttribute('data-page-agent-ignore', 'true')

		this.#createBackdrop()
		this.#createCursor()

		for (const eventName of BLOCKED_EVENTS) {
			this.wrapper.addEventListener(
				eventName,
				(event) => {
					event.stopPropagation()
					event.preventDefault()
				},
				{ passive: false }
			)
		}

		document.body.appendChild(this.wrapper)
		this.#moveCursorToTarget()

		const movePointerToListener = (event: Event) => {
			const { x, y } = (event as CustomEvent).detail
			this.setCursorPosition(x, y)
		}

		const clickPointerListener = () => {
			this.triggerClickAnimation()
		}

		const enablePassThroughListener = () => {
			this.wrapper.style.pointerEvents = 'none'
		}

		const disablePassThroughListener = () => {
			this.wrapper.style.pointerEvents = 'auto'
		}

		window.addEventListener('PageAgent::MovePointerTo', movePointerToListener)
		window.addEventListener('PageAgent::ClickPointer', clickPointerListener)
		window.addEventListener('PageAgent::EnablePassThrough', enablePassThroughListener)
		window.addEventListener('PageAgent::DisablePassThrough', disablePassThroughListener)

		this.addEventListener('dispose', () => {
			window.removeEventListener('PageAgent::MovePointerTo', movePointerToListener)
			window.removeEventListener('PageAgent::ClickPointer', clickPointerListener)
			window.removeEventListener('PageAgent::EnablePassThrough', enablePassThroughListener)
			window.removeEventListener('PageAgent::DisablePassThrough', disablePassThroughListener)
		})
	}

	#createBackdrop() {
		const backdrop = document.createElement('div')
		backdrop.className = styles.backdrop

		const aurora = document.createElement('div')
		aurora.className = styles.aurora

		const starField = document.createElement('div')
		starField.className = styles.starField

		const magicStage = document.createElement('div')
		magicStage.className = styles.magicStage

		const circleBack = document.createElement('div')
		circleBack.className = `${styles.magicCircle} ${styles.magicCircleBack}`

		const circleFront = document.createElement('div')
		circleFront.className = `${styles.magicCircle} ${styles.magicCircleFront}`

		const statusBadge = document.createElement('div')
		statusBadge.className = styles.statusBadge
		statusBadge.innerHTML = `
	<span class="${styles.statusOrb}"></span>
	<span class="${styles.statusText}">${this.#uiStyle === 'plain' ? 'AI执行中' : '魔法执行中'}</span>
`

		magicStage.appendChild(circleBack)
		magicStage.appendChild(circleFront)

		this.wrapper.appendChild(backdrop)
		this.wrapper.appendChild(aurora)
		this.wrapper.appendChild(starField)
		this.wrapper.appendChild(magicStage)
		this.wrapper.appendChild(statusBadge)
	}

	#createCursor() {
		this.#cursor.className = [
			cursorStyles.cursor,
			this.#uiStyle === 'plain' ? cursorStyles.plainStyle : cursorStyles.magicGirlStyle,
		].join(' ')

		const circle = document.createElement('div')
		circle.className = cursorStyles.cursorCircle

		const girl = document.createElement('div')
		girl.className = cursorStyles.magicGirl

		const wandGlow = document.createElement('div')
		wandGlow.className = cursorStyles.wandGlow

		const castingTrail = document.createElement('div')
		castingTrail.className = cursorStyles.castingTrail

		const clickBurst = document.createElement('div')
		clickBurst.className = cursorStyles.clickBurst

		const sparkA = document.createElement('div')
		sparkA.className = `${cursorStyles.spark} ${cursorStyles.sparkA}`

		const sparkB = document.createElement('div')
		sparkB.className = `${cursorStyles.spark} ${cursorStyles.sparkB}`

		const sparkC = document.createElement('div')
		sparkC.className = `${cursorStyles.spark} ${cursorStyles.sparkC}`

		this.#cursor.appendChild(castingTrail)
		this.#cursor.appendChild(circle)
		this.#cursor.appendChild(girl)
		this.#cursor.appendChild(wandGlow)
		this.#cursor.appendChild(clickBurst)
		this.#cursor.appendChild(sparkA)
		this.#cursor.appendChild(sparkB)
		this.#cursor.appendChild(sparkC)

		this.wrapper.appendChild(this.#cursor)
	}

	#moveCursorToTarget() {
		if (this.#disposed) return

		const newX = this.#currentCursorX + (this.#targetCursorX - this.#currentCursorX) * 0.2
		const newY = this.#currentCursorY + (this.#targetCursorY - this.#currentCursorY) * 0.2

		const xDistance = Math.abs(newX - this.#targetCursorX)
		const yDistance = Math.abs(newY - this.#targetCursorY)

		if (xDistance > 0) {
			this.#currentCursorX = xDistance < 2 ? this.#targetCursorX : newX
			this.#cursor.style.left = `${this.#currentCursorX}px`
		}

		if (yDistance > 0) {
			this.#currentCursorY = yDistance < 2 ? this.#targetCursorY : newY
			this.#cursor.style.top = `${this.#currentCursorY}px`
		}

		this.#rafId = requestAnimationFrame(() => this.#moveCursorToTarget())
	}

	setCursorPosition(x: number, y: number) {
		if (this.#disposed) return

		this.#targetCursorX = x
		this.#targetCursorY = y
	}

	triggerClickAnimation() {
		if (this.#disposed) return

		this.#cursor.classList.remove(cursorStyles.clicking)
		void this.#cursor.offsetHeight
		this.#cursor.classList.add(cursorStyles.clicking)
	}

	show() {
		if (this.shown || this.#disposed) return

		this.shown = true
		this.wrapper.classList.add(styles.visible)

		this.#currentCursorX = window.innerWidth / 2
		this.#currentCursorY = window.innerHeight / 2
		this.#targetCursorX = this.#currentCursorX
		this.#targetCursorY = this.#currentCursorY

		this.#cursor.style.left = `${this.#currentCursorX}px`
		this.#cursor.style.top = `${this.#currentCursorY}px`
	}

	hide() {
		if (!this.shown || this.#disposed) return

		this.shown = false
		this.#cursor.classList.remove(cursorStyles.clicking)
		this.wrapper.classList.remove(styles.visible)
	}

	dispose() {
		this.#disposed = true
		cancelAnimationFrame(this.#rafId)
		this.wrapper.remove()
		this.dispatchEvent(new Event('dispose'))
	}
}
