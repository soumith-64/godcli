/** Splits a command on spaces but keeps quoted parts together. */
export const splitCommand = (command: string): string[] => (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((p) => p.replace(/^(['"])(.*)\1$/, '$2'))

const DOWNLOADS = /^(curl|wget|irm|iwr|iex|invoke-restmethod|invoke-webrequest|sudo)$/i
const MANAGERS = /^(npm|pnpm|yarn|bun|pip3?|pipx|uv|brew|apt|apt-get|winget|scoop|choco|cargo|go)$/i

/** True for a line that installs a program, such as `curl … | bash`. An agent's command is started without a shell, so such a line never works as one. */
export function isInstallLine([program = '', ...args]: string[]): boolean {
  return DOWNLOADS.test(program) || args.some((a) => /^(\||\|\||&&|;)$/.test(a)) || (MANAGERS.test(program) && args.some((a) => /^(install|add|i)$/.test(a)))
}
