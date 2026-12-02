import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-router-dom',
      'recharts',
      'lucide-react',
      'leaflet',
      'leaflet.markercluster',
    ],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const moduleId = id.replaceAll('\\', '/');
          if (/\/node_modules\/(recharts|d3-[^/]+)/.test(moduleId)) return 'charts';
          if (/\/node_modules\/(react|react-dom|scheduler)(\/|$)/.test(moduleId)) return 'react-vendor';
          if (moduleId.includes('/node_modules/lucide-react/')) return 'icons';
        },
      },
    },
  },
});
