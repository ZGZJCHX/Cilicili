import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './lib/query'
import { IS_PLAYER } from './lib/nav'
import { startIdle } from './lib/idle'
import { App, PlayerApp } from './app/App'
import { startBoot } from './app/boot'
import './styles/base.css'
startIdle()
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}>{IS_PLAYER ? <PlayerApp /> : <App />}</QueryClientProvider>)
startBoot()
