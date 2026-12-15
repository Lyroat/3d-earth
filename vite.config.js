import { defineConfig } from 'vite';
import { copyFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname, resolve } from 'path';

const STATIC_ASSETS = [
  'earth/main/earth.jpg',
  'earth/main/bump.jpg',
  'Solar_System/textures/sun.jpg',
  'Solar_System/textures/moon.jpg',
  'earth/earth_function/plates/pb-data.json',
  'earth/earth_function/plates/split-data.json',
  'earth/earth_function/plates/textures/汇聚型板块边界.jpg',
  'earth/earth_function/plates/textures/离散型板块边界.jpg',
  'earth/earth_function/plates/textures/转换断层.jpg',
  'earth/earth_function/volcanoes/data.json',
];

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    target: 'es2020',
    minify: 'terser',
    terserOptions: {
      compress: { drop_debugger: true, passes: 2 },
      mangle: { toplevel: true },
      format: { comments: false },
    },
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        solarSystem: resolve(import.meta.dirname, 'Solar_System/system/index.html'),
      },
      output: {
        entryFileNames: 'assets/[hash].js',
        chunkFileNames: 'assets/[hash].js',
        assetFileNames: 'assets/[hash].[ext]',
      },
    },
  },
  plugins: [
    {
      name: 'exclude-local-learning',
      generateBundle(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type !== 'chunk') continue;
          for (const id of Object.keys(output.modules)) {
            if (id.replaceAll('\\', '/').includes('/learning/')) {
              this.error('Exploration tasks are local-only and must not be included in public builds.');
            }
          }
        }
      },
    },
    {
      name: 'copy-static-assets',
      writeBundle() {
        for (const f of STATIC_ASSETS) {
          if (!existsSync(f)) continue;
          const dest = join('dist', f);
          mkdirSync(dirname(dest), { recursive: true });
          copyFileSync(f, dest);
        }
      },
    },
  ],
});
