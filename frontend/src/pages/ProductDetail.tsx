import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/client'
import type { Photo, Product, ProductsMeta, Variant } from '../api/types'
import { uploadPhotos } from '../api/products'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, Sheet, Switch, TextField, useErrorText } from '../components/ui'
import { Chips, ProductImage, StockBadge } from '../components/product'
import { COLORS, COLOR_CODES, isColor } from '../lib/colors'
import { formatMoney, moneyInput, parseMoney } from '../lib/money'
import { fmtDateTime } from '../lib/time'

const LOW = 2

export default function ProductDetail() {
  const { id } = useParams()
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [p, setP] = useState<Product | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<'product' | 'newSize' | Variant | null>(null)

  const load = useCallback(() => {
    setError(null)
    api<Product>(`/api/products/${id}`)
      .then(setP)
      .catch((e) => setError(errorText(e)))
  }, [id, errorText])

  useEffect(load, [load])

  const canEdit = can('product.edit')
  const showCost = can('cost.view')

  async function addPhotos(files: FileList | null) {
    if (!p || !files?.length) return
    const list = Array.from(files)
    setError(null)
    setBusy(t('product.photosUploading', { done: 0, total: list.length }))
    try {
      await uploadPhotos(p.id, list, (done) =>
        setBusy(t('product.photosUploading', { done, total: list.length })),
      )
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
      load()
    }
  }

  async function removePhoto(ph: Photo) {
    if (!confirm(t('product.deletePhotoConfirm'))) return
    try {
      await api(`/api/photos/${ph.id}`, { method: 'DELETE' })
      load()
    } catch (e) {
      setError(errorText(e))
    }
  }

  async function toggleArchive() {
    if (!p) return
    if (!p.archived && !confirm(t('product.archiveConfirm'))) return
    try {
      setP(await api<Product>(`/api/products/${p.id}`, { method: 'PATCH', body: JSON.stringify({ archived: !p.archived }) }))
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" size={20} />
        {t('stock.title')}
      </Button>

      {!p && !error && (
        <div className="stack" aria-busy="true" aria-label={t('common.loading')}>
          <div className="skeleton" style={{ width: '84%', aspectRatio: '1', borderRadius: 'var(--r-lg)' }} />
          <div className="skeleton" style={{ height: 28, width: '70%' }} />
          <div className="skeleton" style={{ height: 16, width: '40%' }} />
        </div>
      )}

      {error && (
        <div className="stack" style={{ marginBottom: 'var(--s-4)' }}>
          <Alert>{error}</Alert>
          {!p && (
            <Button variant="secondary" onClick={load}>
              {t('common.retry')}
            </Button>
          )}
        </div>
      )}

      {p && (
        <>
          <div className="gallery">
            {p.photos.map((ph) => (
              <div key={ph.id} className={`gallery-item${p.photos.length === 1 && !canEdit ? ' gallery-single' : ''}`}>
                <ProductImage src={ph.url} alt={p.name} />
                {canEdit && (
                  <button type="button" className="icon-btn gallery-del" onClick={() => removePhoto(ph)} aria-label={t('product.deletePhoto')}>
                    <Icon name="trash" size={18} />
                  </button>
                )}
              </div>
            ))}
            {p.photos.length === 0 && !canEdit && (
              <div className="gallery-item">
                <ProductImage alt={p.name} />
              </div>
            )}
            {canEdit && p.photos.length < 10 && (
              <label className="gallery-add" style={p.photos.length === 0 ? { width: '100%', aspectRatio: '16 / 9' } : undefined}>
                <Icon name="camera" size={28} />
                <span>{busy ?? t('product.addPhoto')}</span>
                <input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => { addPhotos(e.target.files); e.target.value = '' }} aria-label={t('product.addPhoto')} />
              </label>
            )}
          </div>

          <header className="product-head">
            <h1 className="product-title">{p.name}</h1>
            <p className="product-sub">
              {[p.brand, p.category].filter(Boolean).join(' · ')}
              {p.archived && <span className="badge badge-danger" style={{ marginLeft: 8 }}>{t('product.archived')}</span>}
            </p>
          </header>

          <div className="stack">
            <section>
              <h2 className="section-title">{t('product.sizes')}</h2>
              <ul className="list card">
                {p.variants.map((v) => {
                  const body = (
                    <>
                      <span className="size-pill">{v.size}</span>
                      <span className="list-item-body">
                        <span className="money" style={{ display: 'block', fontSize: 'var(--text-lg)' }}>{formatMoney(v.price_minor)}</span>
                        <span className="list-item-sub mono" style={{ display: 'block' }}>{v.barcode}</span>
                        {showCost && v.cost_minor !== undefined && (
                          <span className="list-item-sub cost-line">
                            <span>{t('product.costShort', { sum: formatMoney(v.cost_minor) })}</span>
                            <span style={{ color: v.price_minor - v.cost_minor >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                              {t('product.profit')} {v.price_minor - v.cost_minor >= 0 ? '+' : '−'}
                              {formatMoney(Math.abs(v.price_minor - v.cost_minor))}
                            </span>
                          </span>
                        )}
                      </span>
                      <StockBadge n={v.stock} low={LOW} text={v.stock ? t('stock.pcs', { n: v.stock }) : t('stock.outShort')} />
                    </>
                  )
                  return (
                    <li key={v.id}>
                      {canEdit ? (
                        <button type="button" className="list-item variant-row" onClick={() => setEditing(v)}>
                          {body}
                        </button>
                      ) : (
                        <div className="list-item variant-row">{body}</div>
                      )}
                    </li>
                  )
                })}
                {canEdit && (
                  <li>
                    <button type="button" className="list-item" style={{ color: 'var(--accent)', fontWeight: 600 }} onClick={() => setEditing('newSize')}>
                      <Icon name="plus" size={20} />
                      {t('product.addSize')}
                    </button>
                  </li>
                )}
              </ul>
            </section>

            {p.description && (
              <section>
                <h2 className="section-title">{t('product.description')}</h2>
                <div className="card" style={{ padding: 'var(--s-4)', whiteSpace: 'pre-line' }}>{p.description}</div>
              </section>
            )}

            <div className="actions-row">
              {p.variants.length > 0 && (
                <Link to={`/labels/${p.id}`} className="btn btn-secondary list-link">
                  <Icon name="printer" size={20} />
                  {t('product.label')}
                </Link>
              )}
              {canEdit && (
                <Button variant="secondary" onClick={() => setEditing('product')}>
                  <Icon name="edit" size={20} />
                  {t('product.edit')}
                </Button>
              )}
            </div>
            {canEdit && (
              <Button variant={p.archived ? 'secondary' : 'danger'} block onClick={toggleArchive}>
                <Icon name="archive" size={20} />
                {p.archived ? t('product.unarchive') : t('product.archive')}
              </Button>
            )}
          </div>

          {editing === 'product' && (
            <ProductSheet product={p} onClose={() => setEditing(null)} onSaved={(np) => { setP(np); setEditing(null) }} />
          )}
          {editing && editing !== 'product' && (
            <VariantSheet
              productId={p.id}
              variant={editing === 'newSize' ? null : editing}
              onClose={() => setEditing(null)}
              onSaved={() => { setEditing(null); load() }}
            />
          )}
        </>
      )}
    </main>
  )
}

function ProductSheet({ product, onClose, onSaved }: { product: Product; onClose: () => void; onSaved: (p: Product) => void }) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const [name, setName] = useState(product.name)
  const [brand, setBrand] = useState(product.brand)
  const [category, setCategory] = useState(product.category)
  const [audience, setAudience] = useState<AudienceValue>((product.audience ?? '') as AudienceValue)
  const [color, setColor] = useState(product.color ?? '')
  const [featured, setFeatured] = useState(!!product.featured)
  const [description, setDescription] = useState(product.description)
  const [meta, setMeta] = useState<ProductsMeta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<ProductsMeta>('/api/products/meta').then(setMeta).catch(() => {})
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(await api<Product>(`/api/products/${product.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, brand, category, audience, color, featured, description }),
      }))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('product.editProduct')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <TextField label={t('product.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid-2">
          <TextField label={t('product.brand')} value={brand} list="brands" onChange={(e) => setBrand(e.target.value)} />
          <TextField label={t('product.category')} value={category} list="categories" onChange={(e) => setCategory(e.target.value)} />
        </div>
        <MetaLists meta={meta} />
        <AudiencePicker value={audience} onChange={setAudience} />
        <ColorPicker value={color} onChange={setColor} />
        <FeaturedSwitch value={featured} onChange={setFeatured} />
        <TextArea label={t('product.description')} value={description} onChange={setDescription} />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy} disabled={!name.trim()}>
          {t('product.save')}
        </Button>
      </form>
    </Sheet>
  )
}

export type AudienceValue = '' | 'men' | 'women' | 'kids' | 'unisex'

/** «Для кого» — раздел витрины (мужчинам / женщинам / детям) */
export function AudiencePicker({ value, onChange }: { value: AudienceValue; onChange: (v: AudienceValue) => void }) {
  const { t } = useI18n()
  const opts: { value: AudienceValue; label: string }[] = [
    { value: 'men', label: t('shop.aud.men') },
    { value: 'women', label: t('shop.aud.women') },
    { value: 'kids', label: t('shop.aud.kids') },
    { value: 'unisex', label: t('shop.aud.unisex') },
    { value: '', label: t('product.audNone') },
  ]
  return (
    <div className="field">
      <span className="field-label">{t('product.audience')}</span>
      <Chips options={opts} value={value} onChange={onChange} label={t('product.audience')} />
    </div>
  )
}

/** Цвет товара — кружки с оттенком (для баннера и «других цветов» на сайте) */
export function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n()
  return (
    <div className="field">
      <span className="field-label">{t('shop.color')}{value && isColor(value) ? ` · ${t(`shop.color.${value}`)}` : ''}</span>
      <div className="color-picker" role="radiogroup" aria-label={t('shop.color')}>
        {COLOR_CODES.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={t(`shop.color.${c}`)}
            title={t(`shop.color.${c}`)} className={`color-dot${value === c ? ' on' : ''}`} style={{ background: COLORS[c] }}
            onClick={() => onChange(value === c ? '' : c)} />
        ))}
      </div>
    </div>
  )
}

/** «Показывать в баннере на главной» */
export function FeaturedSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { t } = useI18n()
  return (
    <div className="stack-tight">
      <Switch label={t('product.featured')} checked={value} onChange={onChange} />
      <p className="field-hint">{t('product.featuredHint')}</p>
    </div>
  )
}

export function MetaLists({ meta }: { meta: ProductsMeta | null }) {
  return (
    <>
      <datalist id="brands">{meta?.brands.map((b) => <option key={b} value={b} />)}</datalist>
      <datalist id="categories">{meta?.categories.map((c) => <option key={c} value={c} />)}</datalist>
    </>
  )
}

export function TextArea({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <textarea className="input textarea" value={value} maxLength={5000} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function VariantSheet({
  productId,
  variant,
  onClose,
  onSaved,
}: {
  productId: number
  variant: Variant | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const { can } = useAuth()
  const errorText = useErrorText()
  const isNew = variant === null
  const canPrice = isNew || can('price.edit')
  const showCost = can('cost.view')
  const [size, setSize] = useState(variant?.size ?? '')
  const [barcode, setBarcode] = useState(variant?.barcode ?? '')
  const [price, setPrice] = useState(variant ? moneyInput(variant.price_minor) : '')
  const [cost, setCost] = useState(variant?.cost_minor !== undefined ? moneyInput(variant.cost_minor) : '')
  const [qty, setQty] = useState('0')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const priceMinor = parseMoney(price)
    const costMinor = cost.trim() ? parseMoney(cost) : 0
    if (!size.trim()) return setError(t('product.needSize'))
    if (priceMinor === null || costMinor === null) return setError(t('product.badMoney'))
    setBusy(true)
    try {
      if (isNew) {
        await api(`/api/products/${productId}/variants`, {
          method: 'POST',
          body: JSON.stringify({
            size: size.trim(),
            barcode: barcode.trim() || null,
            price_minor: priceMinor,
            cost_minor: showCost ? costMinor : 0,
            stock: Math.max(0, parseInt(qty, 10) || 0),
          }),
        })
      } else {
        const patch: Record<string, unknown> = {}
        if (size.trim() !== variant.size) patch.size = size.trim()
        if (barcode.trim() && barcode.trim() !== variant.barcode) patch.barcode = barcode.trim()
        if (canPrice && priceMinor !== variant.price_minor) patch.price_minor = priceMinor
        if (canPrice && showCost && costMinor !== variant.cost_minor) patch.cost_minor = costMinor
        if (Object.keys(patch).length) {
          await api(`/api/variants/${variant.id}`, { method: 'PATCH', body: JSON.stringify(patch) })
        }
      }
      onSaved()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={isNew ? t('product.addSize') : t('product.editSize', { size: variant.size })} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="grid-2">
          <TextField label={t('product.size')} value={size} inputMode="decimal" onChange={(e) => setSize(e.target.value)} />
          {isNew ? (
            <TextField label={t('product.qty')} value={qty} inputMode="numeric" pattern="[0-9]*" onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} />
          ) : (
            <TextField label={t('product.stockLeft')} value={String(variant.stock)} disabled hint={t('product.stockLocked')} />
          )}
        </div>
        <TextField label={t('product.barcode')} value={barcode} inputMode="numeric" className="input mono"
          hint={isNew ? t('product.barcodeAuto') : undefined}
          onChange={(e) => setBarcode(e.target.value.replace(/[^0-9A-Za-z-]/g, ''))} />
        <div className="grid-2">
          <TextField label={t('product.price')} value={price} inputMode="decimal" disabled={!canPrice} onChange={(e) => setPrice(e.target.value)} />
          {showCost && (
            <TextField label={t('product.cost')} value={cost} inputMode="decimal" disabled={!canPrice} onChange={(e) => setCost(e.target.value)} />
          )}
        </div>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" block loading={busy}>
          {t('product.save')}
        </Button>
      </form>
      {!isNew && <Movements variant={variant} onChanged={onSaved} />}
    </Sheet>
  )
}

type Move = { id: number; at: string; delta: number; stock_after: number; kind: string; reason: string; user_name: string | null }

function Movements({ variant, onChanged }: { variant: Variant; onChanged: () => void }) {
  const { t } = useI18n()
  const { can } = useAuth()
  const errorText = useErrorText()
  const [moves, setMoves] = useState<Move[] | null>(null)
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ items: Move[] }>(`/api/variants/${variant.id}/movements?limit=20`).then((r) => setMoves(r.items)).catch(() => setMoves([]))
  }, [variant.id])

  async function adjust(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const n = Number(delta.replace('−', '-').replace(/\s/g, ''))
    if (!Number.isInteger(n) || n === 0) return setError(t('move.badDelta'))
    setBusy(true)
    try {
      await api(`/api/variants/${variant.id}/adjust`, { method: 'POST', body: JSON.stringify({ delta: n, reason: reason.trim() }) })
      onChanged()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="stack" style={{ marginTop: 'var(--s-6)' }}>
      <div className="row" style={{ alignItems: 'center' }}>
        <h3 className="section-title" style={{ padding: 0 }}>{t('move.title')}</h3>
        {can('stock.adjust') && !open && (
          <Button type="button" variant="ghost" style={{ flex: 'none' }} onClick={() => setOpen(true)}>{t('move.adjust')}</Button>
        )}
      </div>
      {open && (
        <form className="card stack" style={{ padding: 'var(--s-4)' }} onSubmit={adjust}>
          <div className="grid-2">
            <TextField label={t('move.delta')} value={delta} inputMode="text" onChange={(e) => setDelta(e.target.value.replace(/[^0-9+\-−]/g, ''))} />
            <TextField label={t('move.reason')} value={reason} placeholder={t('move.reasonHint')} onChange={(e) => setReason(e.target.value)} />
          </div>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={busy} disabled={!delta || reason.trim().length < 3}>{t('product.save')}</Button>
        </form>
      )}
      {moves === null && <div className="skeleton" style={{ height: 80 }} />}
      {moves?.length === 0 && <p className="list-item-sub">{t('move.empty')}</p>}
      {moves && moves.length > 0 && (
        <ul className="list card">
          {moves.map((m) => (
            <li key={m.id} className="list-item">
              <span className="list-item-body">
                <span style={{ display: 'block', fontWeight: 500 }}>{t(`move.kind.${m.kind}` as MessageKey)}</span>
                <span className="list-item-sub">{fmtDateTime.format(new Date(m.at))}{m.user_name && ` · ${m.user_name}`}</span>
                {m.kind === 'adjustment' && m.reason && <span className="list-item-sub" style={{ display: 'block' }}>{m.reason}</span>}
              </span>
              <span className={`move-delta ${m.delta > 0 ? 'move-plus' : 'move-minus'}`}>{m.delta > 0 ? `+${m.delta}` : `−${-m.delta}`}</span>
              <span className="list-item-sub" style={{ minWidth: 44, textAlign: 'right' }}>= {m.stock_after}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
