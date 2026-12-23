export default {
  entry: [
    'renderer/src/renderer.tsx',
    'renderer/src/index.css',
    'renderer/src/**/*.test.{ts,tsx}',
    'renderer/src/**/__tests__/**/*.{ts,tsx}',
    'renderer/src/common/test/**/*.{ts,tsx}',
    'renderer/src/common/mocks/**/*.{ts,tsx}',
  ],
  project: ['renderer/src/**', 'main/src/**', 'preload/src/**'],
  paths: {
    '@/*': ['renderer/src/*'],
  },
  ignore: [
    'renderer/src/route-tree.gen.ts',
    'renderer/src/common/components/illustrations/**',
    'renderer/src/common/components/ui/**',
    'renderer/src/common/components/ai-elements/**',
    'renderer/src/features/chat/components/mcp-server-badge.tsx',
    'renderer/src/features/chat/components/mcp-server-settings.tsx',
    'main/src/system-tray.ts',
  ],
  ignoreDependencies: [
    '@commitlint/config-conventional', // Installed ephemerally in .github/workflows/lint-pr-title.yml
    '@typescript/native', // TS7 compiler invoked via scripts/tsc-native.mjs, not imported
    'electron-winstaller', // Required by maker-squirrel; direct dep for pnpm hoisting
    '@electron-forge/maker-base',
  ],
  ignoreBinaries: [],
  compilers: {
    // this is needed to support css entry files
    // see: https://knip.dev/features/compilers#css
    css: (text: string) => [...text.matchAll(/(?<=@)import[^;]+/g)].join('\n'),
  },
}
