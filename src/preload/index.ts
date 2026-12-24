import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { CHANNELS, PUSH_CHANNELS, type Bridge } from '@shared/ipc'

const channels = new Set<string>(CHANNELS)
const pushes = new Set<string>(PUSH_CHANNELS)

const bridge: Bridge = {
  invoke(channel, ...args) {
    if (!channels.has(channel)) return Promise.reject(new Error(`Unknown channel: ${channel}`))
    return ipcRenderer.invoke(channel, ...args)
  },
  on(event, listener) {
    if (!pushes.has(event)) throw new Error(`Unknown event: ${event}`)
    const handler = (_: IpcRendererEvent, payload: Parameters<typeof listener>[0]): void => listener(payload)
    ipcRenderer.on(event, handler)
    return () => ipcRenderer.removeListener(event, handler)
  }
}

contextBridge.exposeInMainWorld('neurodesk', bridge)
