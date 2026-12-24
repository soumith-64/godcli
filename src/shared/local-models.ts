export interface LocalModel {
  id: string
  name: string
  company: string
  text: string
  /** Size of the download, in GB. */
  size: number
  /** Memory of a computer that runs it comfortably beside other apps, in GB. */
  memory: number
}
/** Models from ollama.com that can use tools, smallest first for each company. Sizes are the ones given there in December 2026. */
export const LOCAL_MODELS: LocalModel[] = [
  { id: 'gpt-oss:20b', name: 'GPT-OSS 20B', company: 'OpenAI', text: 'The open model from the makers of ChatGPT.', size: 14, memory: 24 },
  { id: 'gpt-oss:120b', name: 'GPT-OSS 120B', company: 'OpenAI', text: 'OpenAI\'s larger open model, for workstations.', size: 65, memory: 96 },
  { id: 'llama3.2:3b', name: 'Llama 3.2, 3B', company: 'Meta', text: 'Small and quick. Good for questions, weak at code.', size: 2, memory: 8 },
  { id: 'muse-glimmer-1.5:30b', name: 'Muse Glimmer 1.5, 30B', company: 'Meta', text: 'Meta\'s newest open model, made for agents. Reads pictures too.', size: 19, memory: 32 },
  { id: 'gemma4:e4b', name: 'Gemma 4, E4B', company: 'Google', text: 'A light model for laptops.', size: 9.5, memory: 16 },
  { id: 'nemotron-3.5-lightning:30b', name: 'Nemotron 3.5 Lightning, 30B', company: 'NVIDIA', text: 'Answers quickly for its size.', size: 25, memory: 48 },
  { id: 'qwen3:4b', name: 'Qwen 3, 4B', company: 'Alibaba', text: 'Very small. Good for questions and small edits.', size: 2.5, memory: 8 },
  { id: 'qwen3-coder:30b', name: 'Qwen 3 Coder, 30B', company: 'Alibaba', text: 'A strong coding model that still answers quickly.', size: 19, memory: 32 },
  { id: 'qwen4:35b-a3b', name: 'Qwen 4, 35B', company: 'Alibaba', text: 'For large computers. Reads pictures too.', size: 37, memory: 64 },
  { id: 'ornith:9b', name: 'Ornith 9B', company: 'Ornith', text: 'Made for coding agents, and fits most laptops.', size: 5.6, memory: 16 }
]
/** Companies people look for that have nothing a home computer can run. Checked in December 2026. */
export const NOT_LOCAL: { company: string; text: string; url: string | null }[] = [
  { company: 'Anthropic', text: 'Claude cannot be downloaded: Anthropic runs it only on servers. Use Claude Code or a key instead.', url: null },
  { company: 'Amazon', text: 'Amazon\'s open model, Ergo, takes 626 GB in its smallest form, so it needs a server.', url: 'https://ollama.com/library/ergo' }
]
export const modelPage = (id: string): string => `https://ollama.com/library/${id.split(':')[0]}`

export interface Hardware {
  /** In GB. */
  memory: number
  chip: string
  /** Null when no graphics card was found. */
  graphics: { name: string; memory: number } | null
  /** Apple's own chips, where graphics and programs share the memory. */
  shared: boolean
}
export type Fit = 'fast' | 'slow' | 'no'
/** A "16 GB" computer reports a little less, so there is some slack. */
export function fits(m: Pick<LocalModel, 'size' | 'memory'>, on: Hardware): Fit {
  if (on.graphics && on.graphics.memory >= m.size * 1.15) return 'fast'
  if (m.memory > on.memory * 1.1) return 'no'
  return on.shared ? 'fast' : 'slow'
}
/** What each does best, from most to least able at coding. */
const ABLE = ['qwen4:35b-a3b', 'muse-glimmer-1.5:30b', 'qwen3-coder:30b', 'gpt-oss:20b', 'ornith:9b', 'qwen3:4b']
/** The most able model that answers quickly here. Without fast graphics only a small one is bearable. */
export function bestLocalModel(on: Hardware): LocalModel | null {
  const all = ABLE.map((id) => LOCAL_MODELS.find((m) => m.id === id)!)
  return all.find((m) => fits(m, on) === 'fast') ?? all.find((m) => fits(m, on) === 'slow' && m.size < 7) ?? null
}
