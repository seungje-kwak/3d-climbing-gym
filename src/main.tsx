import './legacyBoot.ts'; // 반드시 App보다 먼저 (라우터가 처음 주소를 읽기 전에 옮김)
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import './app/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
