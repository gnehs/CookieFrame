/** Keeps the `max` results used last. A promise that fails is forgotten, so the next call tries again. */
export class Lru<V> {
  #hits = new Map<string, V>()
  constructor(readonly max: () => number) {}

  get(key: string, make: () => V): V {
    let hit = this.#hits.get(key)
    if (hit === undefined) {
      hit = make()
      if (hit instanceof Promise) hit.catch(() => this.#hits.delete(key))
    } else this.#hits.delete(key)
    this.#hits.set(key, hit)
    if (this.#hits.size > this.max()) this.#hits.delete(this.#hits.keys().next().value!)
    return hit
  }
}
