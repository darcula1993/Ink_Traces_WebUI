import React from 'react'
import ReactDOM from 'react-dom/client'
import { MotionConfig } from 'framer-motion'
import App from './App.jsx'
import { AuthGate } from './components/AuthGate.jsx'
import './styles/tokens.css'
import './index.css'
import './styles/buttons.css'
import './styles/motion.css'
import { installMotion } from './lib/motion.js'

installMotion()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* Notifications and task dialogs move with framer-motion; it follows the system's reduced motion setting too. */}
    <MotionConfig reducedMotion="user">
      <AuthGate component={App} />
    </MotionConfig>
  </React.StrictMode>,
)
