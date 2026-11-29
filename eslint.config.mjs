import nextConfig from 'eslint-config-next'

export default [
  ...nextConfig.map((config) => ({
    ...config,
    rules: {
      ...config.rules,
      'react/no-unescaped-entities': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
    },
  })),
  // The separately deployed vanilla Worker does not use Next.js module semantics.
  { files: ['tools/auapw-operations-worker/**/*.js', 'tools/auapw-operations-worker/**/*.mjs'], rules: { '@next/next/no-assign-module-variable': 'off' } },
  { ignores: ['.next/**', '.eve/**', '.output/**', 'out/**', 'build/**', 'node_modules/**', 'tools/auapw-operations-worker/dist/**', 'tools/auapw-operations-worker/src/ui.js', 'tools/auapw-operations-worker/src/knowledge-data.js'] },
]
