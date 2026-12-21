import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Preview iframes or restricted contexts may block SW registration.
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
