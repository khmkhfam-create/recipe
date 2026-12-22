import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { captureShare } from './share';
import './styles.css';

// ほかのアプリから「共有」で開いたときは、受け取ったものを先に 取っておく
captureShare();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// オフラインでも開けるように(本番の形のときだけ)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // http のときなどは登録できない。アプリは そのまま使える
    });
  });
}
