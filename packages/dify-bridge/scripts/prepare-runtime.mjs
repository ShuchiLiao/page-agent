import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const bridgeDir = path.resolve(__dirname, '..')
const repoRoot = path.resolve(bridgeDir, '../..')

const sourceFile = path.join(repoRoot, 'packages/page-agent/dist/iife/page-agent.demo.js')
const targetDir = path.join(bridgeDir, 'public')
const targetFile = path.join(targetDir, 'page-agent.demo.js')

if (!fs.existsSync(sourceFile)) {
	throw new Error(
		`PageAgent runtime not found: ${sourceFile}\n` +
			'Run npm run build first, or check packages/page-agent build output.'
	)
}

fs.mkdirSync(targetDir, { recursive: true })
fs.copyFileSync(sourceFile, targetFile)

const sizeKb = (fs.statSync(targetFile).size / 1024).toFixed(1)
console.log(`[dify-bridge] runtime copied: ${targetFile} (${sizeKb} KB)`)
