import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';

const shared = {
  plugins: { react },
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
  rules: {
    'react/jsx-uses-vars': 'error',
    'react/jsx-uses-react': 'error',
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
  },
};

export default [
  { ignores: ['dist/**', 'release/**', 'public/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  {
    ...shared,
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ...shared.languageOptions,
      globals: { ...globals.browser, __APP_VERSION__: 'readonly', __GIT_COMMIT__: 'readonly' },
    },
  },
  {
    ...shared,
    files: [
      'desktop/**/*.{js,cjs}',
      'server.js',
      'server/**/*.js',
      'scripts/**/*.{js,mjs}',
      'build/**/*.{js,cjs}',
      'e2e/serve.mjs',
      'vite.config.js',
      'playwright.config.js',
      'eslint.config.js',
    ],
    ignores: ['scripts/**/*.test.js'],
    languageOptions: {
      ...shared.languageOptions,
      globals: globals.node,
    },
  },
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' } },
  {
    ...shared,
    files: ['test/**/*.js', 'e2e/**/*.spec.js', 'e2e/spellHelpers.js', 'scripts/**/*.test.js'],
    languageOptions: {
      ...shared.languageOptions,
      // e2e specs run in Node, but page.evaluate callbacks refer to window and document.
      globals: { ...globals.node, ...globals.browser },
    },
  },
  { files: ['scripts/verify-5etools-source.mjs'], languageOptions: { globals: { DataUtil: 'readonly' } } },
];
