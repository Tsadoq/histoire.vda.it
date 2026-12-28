import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Playwright runs the other folders of `tests/`.
    include: ['tests/unit/**/*.test.{ts,tsx}'],
  },
});
