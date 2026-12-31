import './index.css'
import { holdSideways, wantsFrame } from './utils/sideways'

const root = document.getElementById('root')

if (wantsFrame()) holdSideways(root)
else import('./start.jsx').then(({ start }) => start(root))
