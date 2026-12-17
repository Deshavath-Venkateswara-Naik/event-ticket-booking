import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Fail instead of switching ports: the API only allows this origin.
  server: { port: 5173, strictPort: true },
});
