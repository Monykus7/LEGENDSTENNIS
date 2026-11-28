import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include:['packages/**/*.test.ts','supabase/functions/_shared/**/*.test.ts'], environment:'node', coverage:{include:['packages/engine/src/index.ts']} } });
