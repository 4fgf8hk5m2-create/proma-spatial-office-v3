/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PROMA_FULL_CAMPUS_PREVIEW?: string
  readonly VITE_PROMA_CAMPUS_PREVIEW_SWITCH?: string
  readonly VITE_PROMA_PREVIEW_ASSET_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module '*.css'

declare module 'lucide-react/dist/esm/icons/*.js' {
  import type { ForwardRefExoticComponent, RefAttributes, SVGProps } from 'react'
  const Icon: ForwardRefExoticComponent<SVGProps<SVGSVGElement> & { size?: number | string } & RefAttributes<SVGSVGElement>>
  export default Icon
}
