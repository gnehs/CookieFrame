/**
 * One value from the network, kept for `ttl` ms. For as long again after that the old one is still given
 * out while a new one is fetched, so a frame does not wait for a slow server. Calls at once share a fetch.
 */
export class Refreshed<T> {
  private held: { key: string; value: T; at: number } | null = null
  private pending: { key: string; value: Promise<T> } | null = null

  constructor(private readonly ttl: number) {}

  /** `key` says what `load` asks for; a value held for another key is never given out. */
  async get(key: string, load: () => Promise<T>): Promise<T> {
    const held = this.held?.key === key ? this.held : null
    const age = held ? Date.now() - held.at : Infinity
    if (held && age < this.ttl) return held.value
    const fresh = this.pending?.key === key ? this.pending.value : this.refresh(key, load)
    if (!held || age >= 2 * this.ttl) return fresh
    fresh.catch(() => {})
    return held.value
  }

  private refresh(key: string, load: () => Promise<T>): Promise<T> {
    const value = load()
      .then((v) => {
        // The settings may have changed meanwhile, and what they ask for now wins.
        if (this.pending === mine) this.held = { key, value: v, at: Date.now() }
        return v
      })
      .finally(() => {
        if (this.pending === mine) this.pending = null
      })
    const mine = { key, value }
    this.pending = mine
    return value
  }
}
