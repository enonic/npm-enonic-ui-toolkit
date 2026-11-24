import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite-plus';

const source = (name: string): string =>
  fileURLToPath(new URL(`packages/${name}/src/index.ts`, import.meta.url));

/**
 * Workspace-level configuration: linting, formatting and tests run once over every package.
 * Building is per package — each one carries its own `pack` config, and `vp run -r build`
 * walks them in dependency order.
 */
export default defineConfig({
  lint: {
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ['**/dist/**', '**/*.d.ts'],
  },

  fmt: {
    singleQuote: true,
    sortImports: true,
    ignorePatterns: ['**/dist/**', '.github/**'],
  },

  // Run on commit by the hook dispatcher; `vp check --fix` so lint autofixes ride along.
  staged: {
    '*.{ts,tsx}': 'vp check --fix',
    '*.{json,md,yml,yaml}': 'vp fmt',
  },

  // `vp run -r <task>` walks the packages in dependency order; caching package.json scripts is
  // what makes a second `build` free when nothing changed.
  run: {
    cache: { scripts: true },
  },

  test: {
    environment: 'node',
    include: ['packages/*/src/**/*.{test,spec}.{ts,tsx}'],
    passWithNoTests: true,
    // Type-level tests: `*.test-d.ts` is checked by tsc, so a wrong shape fails instead of passing
    // as a no-op run.
    typecheck: {
      enabled: true,
      include: ['packages/*/src/**/*.test-d.ts'],
    },
    // A DOM test renders `@enonic/ui`, whose dist imports `createPortal` by name from `react`. Left
    // external, `react` resolves through Node to preact/compat's CommonJS build, which has no named
    // exports; transformed by Vite it resolves through the aliases above to the ESM build.
    server: {
      deps: { inline: ['@enonic/ui', '@radix-ui/react-slot', '@radix-ui/react-compose-refs'] },
    },
  },

  // Vitest resolves a DOM test's packages without `module`, so dnd-kit, which has no `exports`,
  // would load its CommonJS build and run its hooks on `react` instead of the aliased Preact.
  ...(process.env.VITEST && {
    environments: { client: { resolve: { mainFields: ['module', 'main'] } } },
  }),

  // The workspace builds and tests on Preact; `react` is what package sources import.
  // These aliases govern lint and tests only — `vp pack` emits `react` as a bare external,
  // and `react`/`react-dom`/`preact` become optional peers with the first component.
  resolve: {
    alias: {
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react-dom/client': 'preact/compat/client',
      'react/jsx-runtime': 'preact/jsx-runtime',
      // Siblings resolve to source in tests, mirroring the root tsconfig `paths`, so a test
      // needs no build and never runs against a stale dist.
      '@enonic/ui-types': source('ui-types'),
      '@enonic/ui-utils/request': fileURLToPath(
        new URL('packages/ui-utils/src/request.ts', import.meta.url),
      ),
      '@enonic/ui-utils/admin-events': fileURLToPath(
        new URL('packages/ui-utils/src/admin-events.ts', import.meta.url),
      ),
      '@enonic/ui-utils': source('ui-utils'),
      '@enonic/ui-kit': source('ui-kit'),
      '@enonic/input-types/data': fileURLToPath(
        new URL('packages/input-types/src/data/index.ts', import.meta.url),
      ),
      '@enonic/input-types/schema': fileURLToPath(
        new URL('packages/input-types/src/schema/index.ts', import.meta.url),
      ),
      '@enonic/input-types': source('input-types'),
    },
    dedupe: ['preact', 'preact/compat'],
  },
});
