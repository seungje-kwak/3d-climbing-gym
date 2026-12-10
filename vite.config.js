import { defineConfig } from 'vite';

// base: './' → dist 폴더를 어떤 경로(GitHub Pages 하위 경로 포함)에 올려도 동작
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1500 },
});
