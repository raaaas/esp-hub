import {createRoot, hydrateRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const container = document.getElementById('root')!;
const initialState = typeof window !== 'undefined' ? window.__ESPHUB_INITIAL__ : undefined;

if (container.hasChildNodes() && initialState) {
  hydrateRoot(container, <App initial={initialState} />);
} else {
  createRoot(container).render(<App initial={initialState} />);
}
