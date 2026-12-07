import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { standalone } from './standalone.mjs';

export default defineConfig({
  // standalone: gra buduje się do jednego pliku `dist/Kolonia-Logiki.html`.
  plugins: [react(), standalone()],
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
