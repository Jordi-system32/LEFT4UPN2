import { defineConfig } from 'vite';

export default defineConfig({
  // En desarrollo queda en /; en Pages el workflow define /<nombre-del-repo>/.
  base: process.env.VITE_BASE_PATH || '/',
});
