// ShopBill PWA (browser) build: the same App.js and src/ as the phone app, drawn with react-native-web.
//   npm run web        -> try it on this PC at http://localhost:5173
//   npm run build:web  -> the finished site in dist-web/ (upload to Netlify / Vercel)
// Files named *.web.js replace the phone file of the same name (camera scanner ...); phone-only libraries
// are replaced by the small stand-ins in web/shims/.
import { defineConfig, transformWithOxc } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const shim = f => here(`./web/shims/${f}`);

// the app's own .js files contain JSX
const jsxInJs = {
  name: 'shopbill-jsx-in-js',
  enforce: 'pre',
  async transform(code, id) {
    const file = id.split('?')[0].replace(/\\/g, '/');
    if (!/\.js$/.test(file) || file.includes('/node_modules/') || !/<[A-Za-z>]/.test(code)) return null;
    return transformWithOxc(code, `${file}x`, { jsx: { runtime: 'automatic' } });
  },
};

export default defineConfig({
  root: here('./web'),
  base: './',
  publicDir: here('./web/public'),
  plugins: [jsxInJs, react()],
  define: {
    __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production'),
    global: 'globalThis',
  },
  resolve: {
    extensions: ['.web.js', '.web.jsx', '.js', '.jsx', '.mjs', '.json'],
    alias: [
      { find: /^react-native$/, replacement: 'react-native-web' },
      // phone-only internals used by react-native-screens
      { find: /^react-native\/Libraries\/Utilities\/codegenNativeComponent(\.js)?$/, replacement: shim('rn-internals.js') },
      { find: /^react-native\/Libraries\/Utilities\/codegenNativeCommands(\.js)?$/, replacement: shim('rn-commands.js') },
      { find: /^react-native\/Libraries\/ReactNative\/AppContainer(\.js)?$/, replacement: shim('rn-appcontainer.js') },
      { find: /^@op-engineering\/op-sqlite$/, replacement: shim('opsqlite.js') },
      { find: /^react-native-print$/, replacement: shim('rn-print.js') },
      { find: /^react-native-html-to-pdf$/, replacement: shim('print.js') },
      { find: /^react-native-share$/, replacement: shim('rn-share.js') },
      { find: /^@react-native-documents\/picker$/, replacement: shim('print.js') },
      { find: /^@react-native-ml-kit\/text-recognition$/, replacement: shim('mlkit.js') },
      { find: /^react-native-vision-camera$/, replacement: shim('native.js') },
      { find: /^react-native-webview$/, replacement: shim('native.js') },
      { find: /^react-native-url-polyfill\/auto$/, replacement: shim('empty.js') },
    ],
  },
  optimizeDeps: {
    exclude: ['react-native-screens'], // react-native-screens: only its web files are used
    include: ['react-native-screens > warn-once'],
    rolldownOptions: { moduleTypes: { '.js': 'jsx' } }, // npm run web: the start-up scan reads App.js (JSX)
  },
  server: { fs: { allow: [here('.')] } },
  build: { outDir: here('./dist-web'), emptyOutDir: true, chunkSizeWarningLimit: 3000 },
});
