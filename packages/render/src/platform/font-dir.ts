import { join } from 'node:path'

/** In a module of its own, so that finding the fonts does not load the renderer. */
export const FONT_DIR = join(import.meta.dir, '..', '..', '..', '..', 'apps', 'server', 'assets', 'fonts')
