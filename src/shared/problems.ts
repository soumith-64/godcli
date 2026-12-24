export type ProblemKind = 'key' | 'signin' | 'account' | 'limit' | 'long' | 'busy' | 'connection' | 'missing' | 'disk' | 'access' | 'unknown' | 'told'
export interface Problem {
  kind: ProblemKind
  /** One or two plain sentences: what happened, and what the person can do. */
  text: string
}

/** Text meant for a developer: codes, traces and data instead of a sentence. */
const RAW = /[{}<>]|\bE[A-Z]{4,}\b|\b(?:Type|Reference|Syntax|Range|Internal|Unknown)Error\b|\bError:|\bat .+:\d+:\d+|\b[45]\d\d\b|\w_\w|undefined|\bnull\b|exit(?:ed)? (?:with )?(?:code|status)|\bsignal\b|\bsocket\b|JSON|SQLITE/
const RULES: [Exclude<ProblemKind, 'unknown' | 'told'>, RegExp, (who: string) => string][] = [
  ['key', /api.?key|x-api-key|authentication_error|invalid.{0,20}\bkey\b|did not accept/i, (who) => `${who} did not accept the API key. Check it on the Agents page, or add a new one.`],
  ['signin', /not (?:logged|signed) in|(?:log|sign).?in (?:again|first|required)|please run .{0,20}login|oauth|unauthori[sz]ed|\b401\b|token.{0,20}expired/i, (who) => `You are signed out of ${who}. Sign in again on the Agents page.`],
  ['account', /credit balance|out of credits|insufficient.{0,20}(?:funds|balance|credit)|billing|payment/i, (who) => `Your ${who} account has no credit left. Add some with the company, or use another agent.`],
  ['limit', /usage limit|rate.?limit|quota|too many requests|\b429\b/i, (who) => `You have reached the usage limit of ${who}. Wait until it starts again, or use another agent.`],
  ['long', /context.?(?:length|window)|too many tokens|prompt is too long|maximum context/i, () => 'This conversation is too long for the model. Start a new one: the shared memory comes along.'],
  ['busy', /overloaded|unavailable|too busy|\b50[0234]\b|\b529\b|capacity/i, (who) => `${who} is too busy just now. Try again in a minute, or use another agent.`],
  ['connection', /fetch failed|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|socket hang up|network|timed? ?out|terminated|connection (?:error|closed|lost)|stream (?:ended|closed)/i, (who) => (who === 'Ollama' ? 'Ollama is not answering. Open it, then try again.' : `${who} could not be reached. Check your internet connection, then try again.`)],
  ['disk', /ENOSPC|disk (?:is )?full/i, () => 'The disk is full. Free some space, then try again.'],
  ['access', /EACCES|EPERM|permission denied/i, () => 'This computer did not allow a file or folder to be opened. Check who may use it, then try again.'],
  ['missing', /ENOENT|command not found|no such file/i, () => 'Something that is needed is no longer there. If a file or folder was moved, open the project again.']
]

/** Turns what a provider or the system reported into something a person can act on. Text that is already plain is kept. */
export function problem(raw: string, who = 'The agent'): Problem {
  const text = raw.trim()
  const plain = text.length > 0 && text.length <= 260 && !RAW.test(text)
  const rule = RULES.find(([, pattern]) => pattern.test(text))
  if (rule) return { kind: rule[0], text: plain && rule[0] !== 'connection' ? text : rule[2](who) }
  return plain ? { kind: 'told', text } : { kind: 'unknown', text: `${who} ran into a problem and stopped. Send your message again, or use another agent.` }
}
/** For a problem in the app itself, where no agent is involved. */
export function plainText(raw: string): string {
  const { kind, text } = problem(raw, 'The service')
  return kind === 'unknown' ? 'That did not work. Please try again.' : text
}
/** Worth one quiet second try, because nothing the person did caused it and nothing they do would help. */
export const isHiccup = (kind: ProblemKind): boolean => kind === 'connection' || kind === 'unknown'
