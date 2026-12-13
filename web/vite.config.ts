import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { copyFileSync, createReadStream, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

// Python for the automation labs runs in the browser (Pyodide, WebAssembly). Its runtime files are served
// from /pyodide/ so the labs work without internet access.
const PYODIDE_FILES = ['pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
const pyodideDir = path.resolve('node_modules/pyodide')
function pyodide(): Plugin {
  return {
    name: 'labpane-pyodide',
    configureServer(server) {
      server.middlewares.use('/pyodide', (req, res, next) => {
        const f = path.join(pyodideDir, path.basename(req.url ?? ''))
        if (!PYODIDE_FILES.includes(path.basename(f)) || !existsSync(f)) return next()
        if (f.endsWith('.wasm')) res.setHeader('content-type', 'application/wasm')
        createReadStream(f).pipe(res)
      })
    },
    writeBundle(opts) {
      const out = path.join(opts.dir ?? 'dist', 'pyodide')
      mkdirSync(out, { recursive: true })
      for (const f of PYODIDE_FILES) copyFileSync(path.join(pyodideDir, f), path.join(out, f))
    },
  }
}

export default defineConfig({
  plugins: [react(), pyodide()],
  server: {
    proxy: {
      '/api': { target: 'http://localhost:3100', ws: true },
    },
  },
})
