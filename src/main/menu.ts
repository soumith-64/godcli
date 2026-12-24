import { Menu, type MenuItemConstructorOptions } from 'electron'

/** Items with a command are carried out by the renderer, so menus and the command palette stay in step. */
export function buildMenu(send: (command: string) => void): Menu {
  const isMac = process.platform === 'darwin'
  const item = (label: string, command: string, accelerator?: string): MenuItemConstructorOptions => ({ label, click: () => send(command), ...(accelerator ? { accelerator } : {}) })
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{ role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, item('Settings…', 'settings', 'Cmd+,'), { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] } as MenuItemConstructorOptions]
      : []),
    {
      label: 'File',
      submenu: [
        item('New Conversation', 'new-conversation', 'CmdOrCtrl+N'), item('Open Folder…', 'open-folder', 'CmdOrCtrl+O'), { type: 'separator' },
        item('Save', 'save', 'CmdOrCtrl+S'), item('Close Tab', 'close-tab', 'CmdOrCtrl+W'),
        ...(isMac ? [] : [{ type: 'separator' } as const, item('Settings…', 'settings', 'Ctrl+,'), { role: 'quit' } as const])
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        item('Command Palette…', 'palette', 'CmdOrCtrl+K'), item('Go to File…', 'go-to-file', 'CmdOrCtrl+P'), item('Search in Project…', 'search', 'CmdOrCtrl+Shift+F'), { type: 'separator' },
        item('Toggle Side Panel', 'toggle-sidebar', 'CmdOrCtrl+B'), item('Toggle Agent Panel', 'toggle-intel', 'CmdOrCtrl+Alt+B'), item('Toggle Terminal', 'toggle-bottom', 'CmdOrCtrl+J'),
        item('Focus Mode', 'focus-mode', 'CmdOrCtrl+Shift+Enter'), { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }
      ]
    },
    { role: 'windowMenu' }
  ]
  return Menu.buildFromTemplate(template)
}
