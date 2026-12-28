import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import CrashScreen from './components/CrashScreen.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </React.StrictMode>
)
