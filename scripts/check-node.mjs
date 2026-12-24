// Stops early, in plain words, when Node is too old. npm only warns about it, leaves out parts that the old Node
// cannot use, and the build then fails with errors that do not mention Node. Keep this file readable by old versions.
import { readFileSync } from 'node:fs'

const HOW = {
  win32: ['Run:  winget install OpenJS.NodeJS.LTS', 'or download the version marked LTS from https://nodejs.org and click through the installer.'],
  darwin: ['Download the version marked LTS from https://nodejs.org and click through the installer.'],
  linux: ['Install the version marked LTS from https://nodejs.org/en/download']
}

/** What to tell the person, or null when their Node is new enough. */
export function nodeProblem(current, wanted, platform) {
  const [major, minor] = current.split('.').map(Number)
  const [needMajor, needMinor] = wanted.replace(/^\D+/, '').split('.').map(Number)
  if (major > needMajor || (major === needMajor && minor >= needMinor)) return null
  return [
    `NeuroDesk AI needs Node.js ${needMajor}.${needMinor} or newer. This computer has ${current}.`,
    '',
    '1. Get the new version.',
    ...(HOW[platform] || HOW.linux).map((line) => `   ${line}`),
    '2. Close this terminal and open a new one, then go back to this folder.',
    '3. Run:  npm install',
    '4. Run:  npm start'
  ].join('\n')
}

const { engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const problem = nodeProblem(process.versions.node, engines.node, process.platform)
if (problem) {
  console.error(`\n${problem}\n`)
  process.exit(1)
}
