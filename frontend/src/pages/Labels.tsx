import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/client'
import type { Product } from '../api/types'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, useErrorText } from '../components/ui'
import { ean13Modules } from '../lib/ean13'
import { formatMoney } from '../lib/money'

export default function Labels() {
  const { productId } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [p, setP] = useState<Product | null>(null)
  const [copies, setCopies] = useState<Record<number, number>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<Product>(`/api/products/${productId}`)
      .then((prod) => {
        setP(prod)
        // По умолчанию — по одной этикетке на каждую пару на складе (минимум одна)
        setCopies(Object.fromEntries(prod.variants.map((v) => [v.id, Math.max(1, v.stock)])))
      })
      .catch((e) => setError(errorText(e)))
  }, [productId, errorText])

  const labels = p?.variants.flatMap((v) => Array.from({ length: copies[v.id] ?? 0 }, (_, i) => ({ v, i }))) ?? []

  return (
    <main className="page">
      <div className="no-print">
        <Button variant="ghost" className="page-back" onClick={() => navigate(-1)}>
          <Icon name="chevronLeft" size={20} />
          {t('common.back')}
        </Button>
        <header className="page-header" style={{ marginTop: 0 }}>
          <h1 className="page-title">{t('label.title')}</h1>
          <Button onClick={() => window.print()} disabled={!labels.length}>
            <Icon name="printer" size={20} />
            {t('label.print')}
          </Button>
        </header>
        {error && <Alert>{error}</Alert>}
        {p && (
          <div className="stack" style={{ marginBottom: 'var(--s-6)' }}>
            <p className="list-item-sub">{t('label.hint')}</p>
            <ul className="list card">
              {p.variants.map((v) => (
                <li key={v.id} className="list-item">
                  <span className="size-pill">{v.size}</span>
                  <span className="list-item-body mono list-item-sub">{v.barcode}</span>
                  <label className="field" style={{ width: 96 }}>
                    <span className="sr-only">{t('label.copies')} {v.size}</span>
                    <input className="input" inputMode="numeric" style={{ minHeight: 'var(--tap)', textAlign: 'center' }}
                      value={copies[v.id] ?? 0}
                      onChange={(e) => setCopies((c) => ({ ...c, [v.id]: Math.min(200, Number(e.target.value.replace(/\D/g, '')) || 0) }))} />
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {p && (
        <div className="labels">
          {labels.map(({ v, i }) => (
            <div key={`${v.id}-${i}`} className="label">
              <div className="label-name">{p.name}</div>
              <div className="label-meta">
                <span className="label-size">{p.brand ? `${p.brand} · ` : ''}{v.size}</span>
                <span className="label-price">{formatMoney(v.price_minor)}</span>
              </div>
              <Barcode code={v.barcode} />
            </div>
          ))}
        </div>
      )}
    </main>
  )
}

function Barcode({ code }: { code: string }) {
  const { t } = useI18n()
  const modules = ean13Modules(code)
  if (!modules) {
    return (
      <>
        <div className="label-digits" style={{ flex: 1, display: 'grid', placeItems: 'center', fontSize: '12pt' }}>{code}</div>
        <div className="label-digits no-print" style={{ color: '#8a5200' }}>{t('label.noEan')}</div>
      </>
    )
  }
  // Сливаем соседние «1» в один прямоугольник — меньше элементов, чётче печать
  const bars: { x: number; w: number; guard: boolean }[] = []
  for (let i = 0; i < modules.length; i++) {
    if (modules[i] !== '1') continue
    let j = i
    while (modules[j + 1] === '1') j++
    const guard = i < 3 || (i >= 45 && i < 50) || i >= 92
    bars.push({ x: i, w: j - i + 1, guard })
    i = j
  }
  return (
    <>
      <svg viewBox="-9 0 113 30" preserveAspectRatio="none" role="img" aria-label={code}>
        {bars.map((b) => (
          <rect key={b.x} x={b.x} y={0} width={b.w} height={b.guard ? 30 : 27} fill="#000" />
        ))}
      </svg>
      <div className="label-digits">{code}</div>
    </>
  )
}
