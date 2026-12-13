import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import '@fontsource/caveat/400.css';
import '@fontsource/caveat/600.css';
import '@fontsource/kalam/400.css';
import '@fontsource/patrick-hand/400.css';
import '@fontsource/playfair-display/400.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles.css';
import { App } from './ui/App';
import { Stage } from './ui/Stage';
import { ErrorBoundary } from './ui/ErrorBoundary';

const mode = new URLSearchParams(location.search).get('mode') === 'stage' || window.tkb?.isStage ? 'stage' : 'presenter';
document.documentElement.dataset.mode = mode;

// A file dropped anywhere but the board (top bar, panels, the Stage window) must not open in the window.
// The board's own drop handler runs first; this only stops the browser's default "open the file".
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

document.documentElement.classList.add(/Mac/i.test(navigator.userAgent) ? 'mac' : 'not-mac');
createRoot(document.getElementById('root')!).render(<ErrorBoundary>{mode === 'stage' ? <Stage /> : <App />}</ErrorBoundary>);
