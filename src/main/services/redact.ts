const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g
]
/** `API_KEY=value`, `"password": "value"` and similar. The name is kept so the text stays readable. */
const ASSIGNMENT = /((?:api[_-]?key|secret|token|passw(?:or)?d|credential)[A-Za-z0-9_-]*["']?\s*[:=]\s*["']?)([^\s"',;]{8,})/gi
const URL_CREDENTIALS = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+(@)/gi

export function redact(text: string): string {
  let out = text
  for (const pattern of PATTERNS) out = out.replace(pattern, '[redacted]')
  return out.replace(URL_CREDENTIALS, '$1[redacted]$2').replace(ASSIGNMENT, '$1[redacted]')
}
export const containsSecret = (text: string): boolean => redact(text) !== text

/** Files that must never be put into AI context or checkpoints automatically. */
export function isSensitivePath(path: string): boolean {
  const parts = path.replace(/\\/g, '/').split('/')
  const name = parts.at(-1)!.toLowerCase()
  if (parts.some((p) => ['.ssh', '.aws', '.gnupg'].includes(p.toLowerCase()))) return true
  if (/^\.env(\..+)?$/.test(name)) return !/\.(example|sample|template)$/.test(name)
  return /\.(pem|key|p12|pfx|keystore|jks)$/.test(name) || /^(id_(rsa|dsa|ecdsa|ed25519)|\.npmrc|\.netrc|\.pypirc|credentials(\.json)?|secrets?\.(json|ya?ml|toml))$/.test(name)
}
