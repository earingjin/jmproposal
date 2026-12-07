import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 실제 서버 모드(npm run dev:backend)에서 /api 요청을 server/로 넘긴다 (INT-01)
const API = process.env.JM_API ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // AI 처리(다시 쓰기·재평가·출력)는 몇 분 걸릴 수 있어 시간 제한을 두지 않는다
    proxy: { '/api': { target: API, changeOrigin: false, timeout: 0, proxyTimeout: 0 } },
  },
});
