import '@fontsource-variable/instrument-sans'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { subscribeToMain } from './state/app'
import { subscribeToChats } from './state/chat'
import { subscribeToOrchestra } from './state/orchestra'
import { subscribeToPreview } from './state/preview'

subscribeToMain()
subscribeToChats()
const Activity = lazy(() => import('./features/Activity'))
const activity = new URLSearchParams(location.search).get('activity')
if (!activity) {
  subscribeToPreview()
  subscribeToOrchestra()
}
createRoot(document.getElementById('root')!).render(activity ? <Suspense><Activity first={activity} /></Suspense> : <App />)
