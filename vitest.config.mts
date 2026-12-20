import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./', import.meta.url)) } },
  test: {
    include: ['lib/**/*.test.ts'],
    environment: 'node',
    // Las pruebas de reportes cargan jspdf/xlsx la primera vez; con toda la suite en paralelo rebasaban los 5 s por defecto.
    testTimeout: 30_000,
  },
});
