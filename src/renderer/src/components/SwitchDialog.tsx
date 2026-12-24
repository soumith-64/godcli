import { CONTINUE_PROMPT } from '@shared/types'
import { ArrowRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, errorText } from '@/lib/api'
import { useApp } from '@/state/app'
import { useChats } from '@/state/chat'
import { AgentGlyph } from './marks'
import { Button, Dialog } from './ui'

/** Shows the exact note the next agent will receive, so nothing is passed on unseen. */
export function SwitchDialog() {
  const switching = useApp((s) => s.switching)
  return switching ? <Open key={`${switching.conversationId}${switching.agentId}`} {...switching} /> : null
}
function Open({ conversationId, agentId }: { conversationId: string; agentId: string }) {
  const agents = useApp((s) => s.agents)
  const from = useApp((s) => s.conversations.find((c) => c.id === conversationId)?.agentId ?? '')
  const [text, setText] = useState<string | null>(null)
  const to = agents.find((a) => a.id === agentId)
  const close = (): void => useApp.setState({ switching: null })
  const fail = (e: unknown): void => useApp.getState().notify('error', errorText(e))

  const go = async (handover: string, start: boolean): Promise<void> => {
    try {
      const next = await api('agents:switch', conversationId, agentId, handover)
      useApp.setState((s) => ({ conversations: s.conversations.map((c) => (c.id === conversationId ? next : c)), switching: null }))
      if (start) await useChats.getState().send(conversationId, CONTINUE_PROMPT, [])
    } catch (e) {
      fail(e)
    }
  }
  useEffect(() => {
    api('agents:handover', conversationId).then((h) => {
      // Nothing has been said yet, so there is nothing to review.
      if (h.text) setText(h.text)
      else void go('', false)
    }).catch((e: unknown) => { fail(e); close() })
  }, [])
  if (text === null) return null
  return (
    <Dialog open wide onClose={close} title={`Hand over to ${to?.name}`} description={`This note goes to ${to?.provider} with your next message. Edit or remove anything you do not want to share.`}>
      <div className="mb-3 flex items-center gap-2 text-text-2"><AgentGlyph id={from} size={20} />{agents.find((a) => a.id === from)?.name}<ArrowRight size={14} className="text-text-3" /><AgentGlyph id={agentId} size={20} />{to?.name}</div>
      <textarea aria-label="Handover note" className="field h-[38vh] font-mono text-xs leading-5" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-4 flex justify-end gap-2"><Button onClick={close}>Cancel</Button><Button onClick={() => void go(text, false)}>Switch, I will write next</Button><Button variant="primary" onClick={() => void go(text, true)}>Switch and continue</Button></div>
    </Dialog>
  )
}
