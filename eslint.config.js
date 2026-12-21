import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'dist-test',
      'dev-dist',
      'node_modules',
      'src/routeTree.gen.ts',
      'playwright-report',
      'test-results',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['src/sw.ts'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // Module boundaries. See "Adding a module" in CLAUDE.md.
    //   core    -> never modules, except the registry src/core/modules.ts
    //   modules -> core and itself only, never another module
    //   routes  -> core and modules
    files: ['src/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'import/resolver': { node: { extensions: ['.ts', '.tsx', '.js', '.mjs'] } },
      'boundaries/elements': [
        { type: 'core', pattern: 'src/core' },
        { type: 'module', pattern: 'src/modules/*', capture: ['name'] },
        { type: 'routes', pattern: 'src/routes' },
        { type: 'app', pattern: 'src/*.{ts,tsx}' },
      ],
      'boundaries/files': [{ pattern: 'src/core/modules.ts', category: 'registry' }],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'allow',
          policies: [
            {
              from: { element: { type: 'core' } },
              disallow: { to: { element: { type: 'module' } } },
              message: 'The core must not import modules. Only src/core/modules.ts may.',
            },
            {
              from: { element: { type: 'module' } },
              disallow: {
                to: {
                  element: {
                    type: 'module',
                    captured: { name: '!{{ from.element.captured.name }}' },
                  },
                },
              },
              message: 'A module must not import another module. Move shared code into src/core.',
            },
            {
              from: { element: { type: 'module' } },
              disallow: { to: { element: { type: 'routes' } } },
              message: 'A module must not import routes.',
            },
            // Last matching policy wins: the registry is the one core file that lists modules.
            {
              from: { file: { categories: 'registry' } },
              allow: { to: { element: { type: 'module' } } },
            },
          ],
        },
      ],
    },
  },
);
