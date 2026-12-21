import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('pwa-update-available', { detail: { updateSW } }));
    },
    onRegisterError() {
      // Preview iframes or restricted contexts may block SW registration.
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
