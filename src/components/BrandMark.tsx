import { brand } from '../lib/brand'
import type { CSSProperties } from 'react'

const artwork = {
  '--brand-light': `url(${brand.logoLight})`,
  '--brand-dark': `url(${brand.logoDark})`,
} as CSSProperties

export default function BrandMark() {
  return (
    <span className="campus-brand" role="img" aria-label={brand.name} style={artwork}>
      <span aria-hidden="true" className="campus-brand-icon" />
      <span className="campus-wordmark" aria-hidden="true">
        <strong>MELNEST</strong><span>Campus</span>
      </span>
    </span>
  )
}
