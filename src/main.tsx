import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Silencioso en entornos restringidos donde el navegador no habilita Service Workers.
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
