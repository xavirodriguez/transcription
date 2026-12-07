import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initOfflineServiceWorker} from './services/offlineAudit';

initOfflineServiceWorker();

createRoot(document.getElementById('root')!).render(<App />);
