import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const renderer = 'src/renderer/src';

/** Lets files of layer `from` import from the listed layers. */
const allow = (from, to) => ({
  from: { element: { type: from } },
  allow: { to: { element: { types: to } } },
});

export default tseslint.config(
  { ignores: ['out', 'dist-web', 'release', 'node_modules', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: [`${renderer}/**/*.{ts,tsx}`],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      'jsx-a11y': jsxA11y,
      boundaries,
    },
    settings: {
      'boundaries/include': [`${renderer}/**/*`],
      'boundaries/elements': [
        { type: 'app', pattern: `${renderer}/app/**` },
        { type: 'feature', pattern: `${renderer}/features/*`, capture: ['feature'] },
        { type: 'design-system', pattern: `${renderer}/design-system/**` },
        { type: 'services', pattern: `${renderer}/services/**` },
        { type: 'mocks', pattern: `${renderer}/mocks/**` },
        { type: 'domain', pattern: `${renderer}/domain/**` },
        { type: 'shared', pattern: `${renderer}/shared/**` },
        { type: 'entry', pattern: `${renderer}/*.{ts,tsx}` },
      ],
      'import/resolver': { typescript: { project: './tsconfig.web.json' } },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      'react-refresh/only-export-components': 'off',
      'jsx-a11y/no-autofocus': 'off',
      // Layering: see docs/architecture.md.
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            allow('entry', ['app', 'design-system', 'shared', 'services', 'domain']),
            allow('app', ['app', 'feature', 'design-system', 'shared', 'services', 'domain']),
            allow('feature', ['feature', 'design-system', 'shared', 'services', 'domain']),
            allow('design-system', ['design-system', 'shared', 'domain']),
            allow('services', ['services', 'mocks', 'domain']),
            allow('mocks', ['mocks', 'domain']),
            allow('shared', ['shared', 'domain']),
            allow('domain', ['domain']),
          ],
        },
      ],
      // A feature reaches another feature only through its public index.ts.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/features/*/*'],
              message: "Import from the feature's index: '@/features/<name>'.",
            },
            {
              group: ['@/mocks', '@/mocks/*'],
              message: 'Features read data through @/services, never mocks.',
            },
            {
              group: ['../../*/**', '../../../**'],
              message: "Use the '@/' alias for cross-folder imports.",
            },
          ],
        },
      ],
    },
  },
  {
    // Mocks are legitimately imported by the service layer and by tests.
    files: [`${renderer}/services/**`, `${renderer}/mocks/**`, '**/*.test.{ts,tsx}'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
