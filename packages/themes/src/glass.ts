/**
 * `glassClarity` as steps away from each glass's own look, which is halfway: `clear` reaches 1 where
 * the glass is fully transparent, `frosted` where it is fully matt. At most one of them is above 0.
 */
export function clarityOf({ glassClarity }: { glassClarity: number }): { clear: number; frosted: number } {
  return { clear: Math.max(0, glassClarity * 2 - 1), frosted: Math.max(0, 1 - glassClarity * 2) }
}

export type Clarity = ReturnType<typeof clarityOf>
