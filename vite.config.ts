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

// npm run build:artifact (--mode artifact): claude.ai 아티팩트로 올리는 시연판.
// 아티팩트 파일 주소 아래에서 돌므로 자원은 상대 경로, 결과는 dist-artifact/
function artifactHtml(): Plugin {
  const search =
    '클라이밍 암장의 벽 정면도와 3D 벽에서 볼더링 문제를 찾아보는 비공식 커뮤니티 웹앱의 시연판입니다. ' +
    '섹션별 정면도에서 홀드를 눌러 그 홀드를 쓰는 문제를 보고, 난이도 칩으로 문제 목록을 거르고, 3D로 벽을 돌려 봅니다. ' +
    '아이디만으로 가입·로그인하는 흐름도 브라우저 안에서 시험해 볼 수 있습니다. 홀드와 문제는 개발용 가상 데이터입니다.';
  return {
    name: 'artifact-html',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html
          // 아티팩트 파일이 다른 출처에서 와도 스타일시트가 막히지 않게
          .replace(/ crossorigin(?=[ >])/g, '')
          .replace(', viewport-fit=cover', '')
          .replace(/(<title>[^<]*<\/title>)/, `$1\n    <meta name="claude:search" content="${search}" />`),
    },
  };
}

export default defineConfig(({ mode }) => ({
  // 경로 기반 라우팅이므로 자원 주소는 절대 경로(/assets/...)여야 깊은 경로에서도 깨지지 않음
  base: mode === 'artifact' ? './' : '/',
  plugins: [react(), mode === 'artifact' ? artifactHtml() : spaFallback()],
  build: { chunkSizeWarningLimit: 800, outDir: mode === 'artifact' ? 'dist-artifact' : 'dist' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'supabase/tests/**/*.test.ts'],
  },
}));
