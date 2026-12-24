import '@fontsource-variable/instrument-sans'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import { createRoot } from 'react-dom/client'
import App from './App'
import { subscribeToMain } from './state/app'
import { subscribeToChats } from './state/chat'
import { subscribeToPreview } from './state/preview'

subscribeToMain()
subscribeToChats()
subscribeToPreview()
createRoot(document.getElementById('root')!).render(<App />)
