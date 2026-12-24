export interface LocalModel {
  id: string
  name: string
  text: string
  /** Size of the download, in GB. */
  size: number
  /** Memory of a computer that runs it comfortably beside other apps, in GB. */
  memory: number
}
/** Models from ollama.com that can use tools. Sizes are the ones given there in December 2026. */
export const LOCAL_MODELS: LocalModel[] = [
  { id: 'qwen3:4b', name: 'Qwen 3, 4B', text: 'The smallest that can still use tools. Good for questions and small edits.', size: 2.5, memory: 8 },
  { id: 'ornith:9b', name: 'Ornith 9B', text: 'Made for coding agents, and fits most laptops.', size: 5.6, memory: 16 },
  { id: 'gpt-oss:20b', name: 'GPT-OSS 20B', text: 'OpenAI\'s open model.', size: 14, memory: 24 },
  { id: 'qwen3-coder:30b', name: 'Qwen 3 Coder, 30B', text: 'A strong coding model that still answers quickly.', size: 19, memory: 32 },
  { id: 'qwen4:35b-a3b', name: 'Qwen 4, 35B', text: 'The strongest here, for large computers. Reads pictures too.', size: 37, memory: 64 }
]
/** The largest model this computer runs comfortably. A "16 GB" computer reports a little less, so there is some slack. */
export const bestLocalModel = (memory: number): LocalModel | null => LOCAL_MODELS.findLast((m) => m.memory <= memory * 1.1) ?? null
