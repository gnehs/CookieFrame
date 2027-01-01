/**
 * Latin letters and digits come from Inter; everything it lacks falls through to Noto Sans TC. Noto
 * Serif TC is for the themes that ask for Ming type by name.
 */
export const FONTS = [
  { name: 'Inter', file: 'Inter-VF.ttf' },
  { name: 'Noto Sans TC', file: 'NotoSansTC-VF.ttf' },
  { name: 'Noto Serif TC', file: 'NotoSerifTC-VF.ttf' },
] as const
