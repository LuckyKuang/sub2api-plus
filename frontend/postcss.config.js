import tailwindcss from '@tailwindcss/postcss'
import consoleSurfaces from './scripts/consoleSurfaces.js'

export default { plugins: [tailwindcss(), consoleSurfaces()] }
