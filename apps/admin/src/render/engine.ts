import { FONTS } from '@cookieframe/render/fonts'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { fetchBlob } from '@/lib/api'
import type { Drawn, FromWorker, Job, Scene, ToWorker } from './protocol'

/**
 * The renderer in its worker, shared by the page and started on first use: a few MB of WASM and
 * fonts, which the browser keeps for later visits. While it starts, and if it cannot, the server draws.
 */
export type EngineState = 'starting' | 'ready' | 'failed'
/** Last frame per slot, or what went wrong drawing it. */
export type SlotState = Drawn | { slot: string; error: string }

let state: EngineState = 'starting'
let worker: Worker | null = null
let sceneId = 0
const slots = new Map<string, SlotState>()
const listeners = new Set<() => void>()

function changed() {
  for (const l of listeners) l()
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}
function fail(message: string) {
  console.error('瀏覽器預覽無法啟動，改用伺服器預覽：', message)
  state = 'failed'
  worker?.terminate()
  changed()
}
const send = (m: ToWorker, transfer: Transferable[] = []) => worker?.postMessage(m, transfer)

function launch() {
  if (worker) return
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = (e) => fail(e.message)
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'failed') return fail(data.message)
    if (data.type === 'ready') state = 'ready'
    else if (data.sceneId !== sceneId) {
      // Drawn just before the scene changed; showing it would flash the old photo.
      if (data.type === 'drawn') data.bitmap.close()
      return
    } else {
      const old = slots.get(data.slot)
      slots.set(data.slot, data.type === 'drawn' ? data : { slot: data.slot, error: data.message })
      if (old && 'bitmap' in old) old.bitmap.close()
    }
    changed()
  }
  Promise.all(FONTS.map(async ({ name, file }) => ({ name, data: await (await fetchBlob(`/api/Admin/Preview/Fonts/${file}`)).blob.arrayBuffer() })))
    .then((fonts) => send({ type: 'start', fonts }, fonts.map((f) => f.data)))
    .catch((e: Error) => {
      fail(e.message)
      // A lost connection is worth another try on the next visit.
      worker = null
    })
}

export function useEngine(): EngineState {
  useEffect(() => {
    if (!worker) state = 'starting'
    launch()
  }, [])
  return useSyncExternalStore(subscribe, () => state)
}

export const useSlot = (slot: string) => useSyncExternalStore(subscribe, () => slots.get(slot))

export function setScene(scene: Scene) {
  for (const s of slots.values()) if ('bitmap' in s) s.bitmap.close()
  slots.clear()
  send({ type: 'scene', id: ++sceneId, scene })
  changed()
}

export const requestDraw = (job: Job) => send({ type: 'draw', job })

/** Paints a slot's newest frame; keeps the last one while the next is being drawn. */
export function useSlotCanvas(slot: string) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawn = useSlot(slot)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !drawn || !('bitmap' in drawn)) return
    if (canvas.width !== drawn.bitmap.width) canvas.width = drawn.bitmap.width
    if (canvas.height !== drawn.bitmap.height) canvas.height = drawn.bitmap.height
    canvas.getContext('2d')!.drawImage(drawn.bitmap, 0, 0)
  }, [drawn])
  return ref
}
