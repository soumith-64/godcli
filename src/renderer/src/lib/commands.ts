import { api, errorText } from './api'
import { useApp, type PageId } from '@/state/app'
import { openPreview } from '@/state/preview'
import { useDocs } from '@/state/docs'

/** Saves the file the person is typing in, which may be on either side of a split view. */
export async function saveActive(): Promise<void> {
  const { tabs, activeTab, notify } = useApp.getState()
  const focused = document.activeElement?.closest<HTMLElement>('[data-tab]')?.dataset.tab
  const tab = tabs.find((t) => t.id === (focused ?? activeTab))
  if (tab?.type !== 'file') return
  try {
    if (!(await useDocs.getState().save(tab.path))) notify('warn', 'This file changed on disk. Choose which version to keep.')
  } catch (error) {
    notify('error', errorText(error))
  }
}
/** Set by the shell, which owns the confirmation dialog for unsaved files. */
export const closing: { request: (tabId: string) => void } = { request: () => {} }

export interface Command {
  id: string
  title: string
  keys?: string
  run: () => void
}
const app = useApp.getState
const page = (id: PageId, title: string): Command => ({ id: `page-${id}`, title, run: () => app().openPage(id) })

export const COMMANDS: Command[] = [
  { id: 'new-conversation', title: 'New conversation', keys: 'N', run: () => void app().newConversation() },
  { id: 'open-folder', title: 'Open folder…', keys: 'O', run: () => void app().pickProject() },
  { id: 'go-to-file', title: 'Go to file…', keys: 'P', run: () => useApp.setState({ palette: 'files' }) },
  { id: 'search', title: 'Search in project', keys: '⇧F', run: () => { useApp.setState({ sidebarView: 'search' }); app().setLayout({ sidebar: true }) } },
  { id: 'save', title: 'Save file', keys: 'S', run: () => void saveActive() },
  { id: 'close-tab', title: 'Close tab', keys: 'W', run: () => closing.request(app().activeTab) },
  { id: 'toggle-rail', title: 'Show or hide the names of the icons', run: () => app().setLayout({ railOpen: !app().settings.layout.railOpen }) },
  { id: 'toggle-sidebar', title: 'Toggle side panel', keys: 'B', run: () => app().setLayout({ sidebar: !app().settings.layout.sidebar }) },
  { id: 'toggle-intel', title: 'Toggle agent panel', keys: '⌥B', run: () => app().setLayout({ intel: !app().settings.layout.intel }) },
  { id: 'toggle-bottom', title: 'Toggle terminal', keys: 'J', run: () => app().setLayout({ bottom: !app().settings.layout.bottom }) },
  { id: 'watch', title: 'Watch the agent in its own window', run: () => { const id = app().chatId; if (id) void api('activity:open', id) } },
  { id: 'local-models', title: 'Download a model to this computer', run: () => app().openPage('agents') },
  { id: 'preview', title: 'Open the web preview', run: () => openPreview() },
  { id: 'split', title: 'Split the view, or join it again', keys: '\\', run: () => app().toggleSplit() },
  { id: 'focus-mode', title: 'Toggle focus mode', keys: '⇧↩', run: () => useApp.setState({ focusMode: !app().focusMode }) },
  page('home', 'Open home'), page('agents', 'Open agents'), page('orchestra', 'Open Orchestra, a team of agents'), page('memory', 'Open shared memory'), page('tasks', 'Open tasks'), page('timeline', 'Open history'), page('compare', 'Compare agents'), page('extensions', 'Open extensions'),
  { ...page('settings', 'Open settings'), id: 'settings', keys: ',' },
  { id: 'color-mode', title: 'Switch between dark and light', run: () => void app().setSettings({ colorMode: app().settings.colorMode === 'dark' ? 'light' : 'dark' }) },
  { id: 'refresh-agents', title: 'Look for installed agents again', run: () => void api('agents:refresh') }
]
export function runCommand(id: string): void {
  if (id === 'palette') useApp.setState({ palette: app().palette ? null : 'commands' })
  else COMMANDS.find((c) => c.id === id)?.run()
}
