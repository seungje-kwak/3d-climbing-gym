import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

// 깊은 경로(/gym/ara/problems/...)를 주소창에 직접 쳐도 뜨도록 SPA fallback 파일을 만든다.
//  - Cloudflare Pages: public/_redirects (/* → /index.html 200)
//  - GitHub Pages 등: dist/404.html = index.html 복사본
function spaFallback(): Plugin {
  return {
    name: 'spa-fallback-404',
    apply: 'build',
    closeBundle() {
      const dist = resolve(import.meta.dirname, 'dist');
      copyFileSync(resolve(dist, 'index.html'), resolve(dist, '404.html'));
    },
  };
}

export default defineConfig({
  // 경로 기반 라우팅이므로 자원 주소는 절대 경로(/assets/...)여야 깊은 경로에서도 깨지지 않음
  base: '/',
  plugins: [react(), spaFallback()],
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'supabase/tests/**/*.test.ts'],
  },
});
