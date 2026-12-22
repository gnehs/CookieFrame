import { appendFileSync, readFileSync } from 'node:fs'

/** Speaks the matte-worker protocol; the "model" file says what to do with the next image. */
const { modelPath } = JSON.parse(process.argv[2]!)

process.on('message', (rgb: Uint8Array) => {
  const behaviour = readFileSync(modelPath, 'utf8')
  appendFileSync(`${modelPath}.runs`, `${process.pid} ${behaviour}\n`)
  if (behaviour === 'crash') process.kill(process.pid, 'SIGKILL')
  if (behaviour === 'hang') return
  if (behaviour === 'error') return process.send!({ ok: false, error: 'CUDA out of memory' })
  process.send!({ ok: true, grey: new Uint8Array(rgb.length / 3).fill(200), device: 'cpu', cudaError: behaviour === 'no-gpu' ? 'no CUDA-capable device' : null })
})
process.on('disconnect', () => process.exit())
