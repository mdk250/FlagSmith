import flagsmithTyped from './tools/flagsmith-typed/src/eslint-plugin.mjs';

export default [
  {
    files: ['demo/**/*.js'],
    ignores: ['demo/flagsmith.gen.js', 'demo/config.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
    plugins: { 'flagsmith-typed': flagsmithTyped },
    rules: { 'flagsmith-typed/literal-names': 'error' },
  },
];
