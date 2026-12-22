import { and, eq } from 'drizzle-orm'
import type { Layout, PixelSize, ThemeId } from '@cookieframe/shared'
import { schema, type Db } from '../db'

/** Raise when a font, theme or scoring change moves the clock; layouts chosen for the old look are then redone. */
const REVISION = 3

/** Per photo × device size × theme layout decisions (§2.1 step 4), reused on every later render. */
export class LayoutStore {
  constructor(private readonly db: Db) {}

  private where(assetId: string, size: PixelSize, theme: ThemeId) {
    return and(eq(schema.layouts.assetId, assetId), eq(schema.layouts.width, size.width), eq(schema.layouts.height, size.height), eq(schema.layouts.theme, theme))
  }

  get(assetId: string, size: PixelSize, theme: ThemeId): Layout | null {
    const r = this.db.select().from(schema.layouts).where(this.where(assetId, size, theme)).get()
    if (!r) return null
    const { revision, ...layout } = JSON.parse(r.layoutJson) as Layout & { revision?: number }
    return revision === REVISION ? layout : null
  }

  put(assetId: string, size: PixelSize, theme: ThemeId, layout: Layout): void {
    const row = { assetId, width: size.width, height: size.height, theme, layoutJson: JSON.stringify({ ...layout, revision: REVISION }), updatedAt: new Date() }
    this.db
      .insert(schema.layouts)
      .values(row)
      .onConflictDoUpdate({ target: [schema.layouts.assetId, schema.layouts.width, schema.layouts.height, schema.layouts.theme], set: { layoutJson: row.layoutJson, updatedAt: row.updatedAt } })
      .run()
  }

  deleteForAsset(assetId: string): void {
    this.db.delete(schema.layouts).where(eq(schema.layouts.assetId, assetId)).run()
  }
}
