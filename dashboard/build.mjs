import { build } from 'esbuild'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'

await mkdir('public', { recursive: true })
await build({
  entryPoints: ['src/app.tsx'],
  outfile: 'public/app.js',
  bundle: true,
  minify: true,
  external: ['/dm-sans.woff2'],
  target: 'es2022',
  legalComments: 'linked',
  define: { 'process.env.NODE_ENV': '"production"' },
})
await copyFile('src/index.html', 'public/index.html')
const font = 'node_modules/@fontsource-variable/dm-sans/'
await copyFile(font + 'files/dm-sans-latin-standard-normal.woff2', 'public/dm-sans.woff2')
await copyFile(font + 'LICENSE', 'public/FONT-LICENSE.txt')
const packages = ['react', 'react-dom', 'scheduler', 'lucide-react', 'fflate']
const notices = await Promise.all(
  packages.map(async (p) => p + '\n' + (await readFile('node_modules/' + p + '/LICENSE', 'utf8'))),
)
await writeFile('public/THIRD-PARTY.txt', notices.join('\n\n'))
