/** Words that ask for work on the project. Anything else that is short is treated as conversation. */
const WORK = /\b(add|build|change|check|clean|compile|convert|create|debug|delete|deploy|design|develop|fix|generate|implement|improve|install|integrate|make|merge|migrate|move|optimi[sz]e|plan|refactor|remove|rename|replace|review|rewrite|run|set ?up|solve|test|translate|update|upgrade|write)\b/i
/** A path, a file name, code or an address. */
const POINTS_AT_CODE = /[`{}<>;=]|\/\w|\\\w|\b[\w-]+\.[a-z]{1,5}\b/i

/**
 * Whether a message is light enough for the fastest model. It is decided here, without asking a model, because
 * asking would take as long as the answer. A wrong guess is safe: a quick model that wants to change something
 * is replaced by the full one before anything happens.
 */
export const isQuick = (text: string): boolean => text.length <= 200 && text.split('\n').length <= 3 && !WORK.test(text) && !POINTS_AT_CODE.test(text)

/** Work where a wrong first idea costs more time than thinking does. */
const HARD = /\b(debug|fix|bugs?|errors?|fail(?:s|ed|ing)?|crash\w*|why|refactor|rewrite|migrate|merge|optimi[sz]e|faster|performance|secur\w*|design|architect\w*|review|plan|every|all|entire|whole|project)\b/i

/**
 * Whether a piece of work is small and clear, such as "create a page with a heading", so the full model can start
 * with little thinking. It thinks as usual again once the work turns out to be longer or something fails.
 */
export const isBrief = (text: string): boolean => text.length <= 300 && text.split('\n').length <= 4 && !HARD.test(text)

const GREETING = /^(?:(?:hi+|hello|hey+|yo|hola|namaste|good (?:morning|afternoon|evening|night)|thanks?(?: you)?(?: so much| a lot)?|thx|bye|goodbye|see you|how are you(?: doing)?(?: today)?|how's it going|what's up|sup|who are you|what can you do|there|bro|man|gemini|claude|grok)[\s,.!?]*)+$/i

/**
 * Whether a message is only a greeting or thanks, so there is nothing in the project to look at. Words such as
 * "ok" and "yes" are left out on purpose: they often mean "go ahead".
 */
export const isGreeting = (text: string): boolean => text.length <= 80 && GREETING.test(text.trim().replaceAll('’', "'"))

/** One model to try, and how hard it should think. Null leaves that to the service. */
export interface Choice {
  model: string
  effort: string | null
}

/** The number in a model name, so that newer versions sort first: gemini-3.8-flash is 3.8. */
export const versionOf = (id: string): number => Number(/(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0)
export const newestFirst = (ids: string[]): string[] => ids.toSorted((a, b) => versionOf(b) - versionOf(a) || a.length - b.length)
