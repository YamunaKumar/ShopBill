module.exports = {
  root: true,
  extends: '@react-native',
  ignorePatterns: ['dist-web/', 'vite.config.mjs', 'supabase/functions/'], // the built PWA, its build settings, Supabase (Deno) functions
  overrides: [
    // the PWA (browser) files: web/ and *.web.js
    { files: ['web/**/*.js', 'src/**/*.web.js'], env: { browser: true, es2022: true } },
  ],
};
