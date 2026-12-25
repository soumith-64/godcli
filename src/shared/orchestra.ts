import type { AgentInfo, OrchestraMember, OrchestraTeam, RuleSet } from './types'

export const MAX_STEPS = 5
const member = (id: string, name: string, part: OrchestraMember['part'], instructions: string, rules: string[] = []): OrchestraMember => ({ id, name, part, agentId: null, model: null, instructions, rules })

/** Rules as Markdown, ready to use. A person's own version with the same id takes the place of one of these. */
export const RULE_SETS: RuleSet[] = [
  { id: 'clean-code', name: 'Clean code', text: '# Clean code\n\n- Follow the style that is already in the project.\n- Use clear names. A comment says why, not what.\n- Keep functions short, with one job each.\n- Reuse what exists before you write something new.\n- Leave no dead code, debug output or unused imports.' },
  { id: 'security-first', name: 'Security first', text: '# Security first\n\n- Never put a password, key or token in code, logs or test data.\n- Check everything that comes from outside before you use it.\n- Use parameters in database queries, and escape text shown on a page.\n- Ask for the least access that works.\n- Say so clearly when something looks unsafe, even if it was not asked about.' },
  { id: 'test-first', name: 'Test first', text: '# Test first\n\n- Write or update a test before the code it covers.\n- Cover the normal case, the empty case and one failure.\n- Run the tests and report the real result.\n- Never weaken or skip a test to make it pass.' },
  { id: 'quick-prototype', name: 'Quick prototype', text: '# Quick prototype\n\n- Get something that works on the screen as soon as possible.\n- Use the fewest files and packages that do the job.\n- Leave out settings and options nobody asked for.\n- End with one line on what is still missing.' },
  { id: 'web-for-everyone', name: 'Web pages for everyone', text: '# Web pages for everyone\n\n- Every control works from the keyboard and has a name.\n- Text is easy to read on its background.\n- Pages work on a phone and on a wide screen.\n- Pictures have a description, and movement stops for people who ask for less.' },
  { id: 'explain-simply', name: 'Explain simply', text: '# Explain simply\n\n- Write for someone who is new to programming.\n- Explain each technical word the first time you use it.\n- Say what changed, why, and how to try it, in a few short sentences.' }
]
const LEAD = 'Split the task into the fewest steps that make sense, and give each one to the member it suits best.'
export const TEAMS: OrchestraTeam[] = [
  { id: 'build-and-check', name: 'Build and check', description: 'One plans, one builds and another looks for mistakes.', rules: ['clean-code'], members: [
    member('lead', 'Lead', 'lead', LEAD),
    member('builder', 'Builder', 'worker', 'Make the change in the smallest number of clear edits. Check that it works before you finish.'),
    member('reviewer', 'Reviewer', 'reviewer', 'Look for mistakes, missing cases and security problems. Point to the file and line.')
  ] },
  { id: 'full-team', name: 'Full team', description: 'Design, code, tests and a last look, each by its own member.', rules: ['clean-code', 'security-first'], members: [
    member('lead', 'Lead', 'lead', LEAD),
    member('designer', 'Designer', 'worker', 'Take care of what people see: layout, wording, colours and how it feels to use.', ['web-for-everyone']),
    member('coder', 'Coder', 'worker', 'Write the logic behind it. Keep it simple and fast.'),
    member('tester', 'Tester', 'worker', 'Write tests for the new behaviour and run them. Report real failures.', ['test-first']),
    member('reviewer', 'Reviewer', 'reviewer', 'Look for mistakes, missing cases and security problems. Point to the file and line.')
  ] },
  { id: 'quick-pair', name: 'Quick pair', description: 'Two builders and no review, for a fast first version.', rules: ['quick-prototype'], members: [
    member('lead', 'Lead', 'lead', `${LEAD} Two steps are usually enough.`),
    member('first', 'First builder', 'worker', 'Build the main part so that it runs.'),
    member('second', 'Second builder', 'worker', 'Finish what the first builder left open, and make it look good.')
  ] }
]

/** The ready-made ones, with the person's own versions in their place and their additions at the end. */
export const withOwn = <T extends { id: string }>(ready: T[], own: T[]): T[] => [...ready.map((r) => own.find((o) => o.id === r.id) ?? r), ...own.filter((o) => !ready.some((r) => r.id === o.id))]

const usable = (a: AgentInfo): boolean => a.installed && a.auth !== 'signed-out' && (a.connected || a.setup === 'program')
/** Stronger agents first; models on this computer last, because they are the slowest. */
const ORDER = ['claude', 'codex', 'claude-api', 'openai-api', 'gemini-api', 'antigravity', 'copilot', 'muse', 'xai-api', 'openrouter-api', 'groq-api']
const rank = (a: AgentInfo): number => (a.id === 'ollama' ? 99 : (ORDER.indexOf(a.id) + 50) % 50)
export const readyAgents = (agents: AgentInfo[]): AgentInfo[] => agents.filter(usable).toSorted((a, b) => Number(b.connected) - Number(a.connected) || rank(a) - rank(b))

/** Who plays which part. Members without an agent of their own share the ready ones, so a review comes from another agent when there is one. */
export function cast(team: OrchestraTeam, agents: AgentInfo[]): (AgentInfo | null)[] {
  const ready = readyAgents(agents)
  let next = 0
  return team.members.map((m) => {
    if (m.agentId) return ready.find((a) => a.id === m.agentId) ?? null
    if (ready.length === 0) return null
    if (m.part === 'lead') return ready[0]!
    return ready[next++ % ready.length]!
  })
}

/** Reads "1. Builder: Make the page. Details" lines. Names that are not in the team are left out. */
export function readPlan(text: string, members: OrchestraMember[]): { memberId: string; title: string; instructions: string }[] {
  const steps: { memberId: string; title: string; instructions: string }[] = []
  for (const line of text.replaceAll('**', '').split('\n')) {
    const found = /^\s*\d+[.)]\s*\[?([^:\]]{1,60}?)\]?\s*(?::|\s-|\s–|\s—)\s*(.+)$/.exec(line)
    if (!found) {
      // A step may run on over several lines.
      const last = steps.at(-1)
      if (last && line.trim() && /^\s/.test(line)) last.instructions += `\n${line.trim()}`
      continue
    }
    const name = found[1]!.trim().toLowerCase()
    const who = members.find((m) => m.part === 'worker' && m.name.toLowerCase() === name)
    if (!who) continue
    const instructions = found[2]!.trim()
    const title = instructions.split(/(?<=[.!?])\s/)[0]!.replace(/[.:]$/, '')
    steps.push({ memberId: who.id, title: title.length > 90 ? `${title.slice(0, 89).trimEnd()}…` : title, instructions })
  }
  return steps.slice(0, MAX_STEPS)
}
/** Whether a review asks for changes. Anything unclear counts as no, so that a review never sets off work by accident. */
export const wantsFix = (review: string): boolean => /^\W*FIX\b/m.test(review)
