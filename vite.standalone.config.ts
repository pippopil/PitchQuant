import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        'virtual:pwa-register': path.resolve(__dirname, 'src/stubs/pwaRegisterStub.ts'),
      },
    },
    build: {
      outDir: 'dist-standalone',
      emptyOutDir: true,
      cssCodeSplit: false,
      assetsInlineLimit: 10_000_000,
      rollupOptions: {
        output: {
          format: 'iife' as const,
          name: 'PitchQuantStandalone',
        },
      },
    },
  };
});
