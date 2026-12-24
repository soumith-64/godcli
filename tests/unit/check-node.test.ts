import { describe, expect, it } from 'vitest'
import { nodeProblem } from '../../scripts/check-node.mjs'

describe('the Node version check', () => {
  it('accepts the oldest supported version and newer ones', () => {
    for (const version of ['22.12.0', '22.20.1', '24.0.0', '26.1.0']) expect(nodeProblem(version, '>=22.12', 'win32')).toBeNull()
  })
  it('names both versions and the way to update on each system', () => {
    for (const version of ['20.18.0', '22.11.0']) {
      const problem = nodeProblem(version, '>=22.12', 'win32')
      expect(problem).toContain('needs Node.js 22.12 or newer')
      expect(problem).toContain(`has ${version}`)
      expect(problem).toContain('winget install OpenJS.NodeJS.LTS')
    }
    expect(nodeProblem('20.18.0', '>=22.12', 'darwin')).not.toContain('winget')
    expect(nodeProblem('20.18.0', '>=22.12', 'freebsd')).toContain('nodejs.org')
  })
})
