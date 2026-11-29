import { useState } from 'react'
import { Icon } from './Icon'

/** Фото товара: ленивая загрузка, плавное появление, заглушка без фото */
export function ProductImage({ src, alt, className = '', eager }: { src?: string; alt: string; className?: string; eager?: boolean }) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className={`pimg ${className}`}>
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : 'auto'}
          decoding="async"
          className={loaded ? 'loaded' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="pimg-empty" aria-hidden="true">
          <Icon name="shoe" size={28} />
        </span>
      )}
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
}) {
  return (
    <label className="search">
      <Icon name="search" size={18} />
      <span className="sr-only">{placeholder}</span>
      <input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="search-clear" onClick={() => onChange('')} aria-label="×">
          <Icon name="close" size={14} />
        </button>
      )}
    </label>
  )
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="chips-row" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`chip${o.value === value ? ' chip-on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Бейдж остатка: обычный / заканчивается / нет */
export function StockBadge({ n, low, text }: { n: number; low: number; text: string }) {
  const kind = n === 0 ? 'badge-danger' : n <= low ? 'badge-warning' : ''
  return <span className={`badge ${kind}`}>{text}</span>
}
