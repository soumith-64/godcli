import { ExternalLink } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from './ui'

export const WatchWindow = ({ conversationId, size = 'sm' }: { conversationId: string; size?: 'sm' | 'md' }) => (
  <Button size={size} onClick={() => void api('activity:open', conversationId)}><ExternalLink size={13} />Watch in its own window</Button>
)
