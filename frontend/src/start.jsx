import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import CrashScreen from './components/CrashScreen.jsx'
import { joinFrame } from './utils/sideways'

export function start(root) {
  joinFrame()
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <CrashScreen>
        <App />
      </CrashScreen>
    </React.StrictMode>
  )
}
