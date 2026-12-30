import '@fontsource/ibm-plex-sans-thai-looped/thai-400.css';
import '@fontsource/ibm-plex-sans-thai-looped/thai-600.css';
import './styles/app.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { init } from './store/library';

createRoot(document.getElementById('root')!).render(<App />);
void init();
