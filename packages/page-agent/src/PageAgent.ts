/**
 * Copyright (C) 2025 Alibaba Group Holding Limited
 * All rights reserved.
 */
import { type AgentConfig, PageAgentCore } from '@page-agent/core'
import { PageController, type PageControllerConfig } from '@page-agent/page-controller'
import { Panel, type PanelConfig } from '@page-agent/ui'

export * from '@page-agent/core'

export type PageAgentConfig = AgentConfig &
	PageControllerConfig &
	Omit<PanelConfig, 'language'> & {
		/**
		 * Whether to create and display the built-in PageAgent panel.
		 *
		 * Set to false when PageAgent is used as a hidden runtime engine,
		 * for example when Dify or another custom UI is responsible for display.
		 *
		 * @default true
		 */
		showPanel?: boolean
	}

export class PageAgent extends PageAgentCore {
	panel?: Panel

	constructor(config: PageAgentConfig) {
		const pageController = new PageController({
			...config,
			enableMask: config.enableMask ?? true,
		})

		super({ ...config, pageController })

		const shouldCreatePanel = config.showPanel ?? true

		if (shouldCreatePanel) {
			this.panel = new Panel(this, {
				language: config.language,
				promptForNextTask: config.promptForNextTask,
			})
		}
	}
}
