module.exports = {
  root: true,
  extends: '@react-native',
  ignorePatterns: ['dist-web/', 'vite.config.mjs'], // the built PWA and its build settings
  overrides: [
    // the PWA (browser) files: web/ and *.web.js
    { files: ['web/**/*.js', 'src/**/*.web.js'], env: { browser: true, es2022: true } },
  ],
};
