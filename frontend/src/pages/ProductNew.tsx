import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { uploadPhotos } from '../api/products'
import type { Product, ProductsMeta } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useI18n } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, TextField, useErrorText } from '../components/ui'
import { MetaLists, TextArea } from './ProductDetail'
import { parseMoney } from '../lib/money'

type Row = { key: number; size: string; barcode: string; price: string; cost: string; qty: string }

let rowKey = 0
const emptyRow = (from?: Row): Row => ({
  key: ++rowKey,
  size: '',
  barcode: '',
  // Цена обычно одна на все размеры — подставляем из предыдущей строки
  price: from?.price ?? '',
  cost: from?.cost ?? '',
  qty: '1',
})

export default function ProductNew() {
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const showCost = can('cost.view')
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [params] = useSearchParams()
  // Из сканера: штрихкод отсканированного товара, которого нет в базе
  const [rows, setRows] = useState<Row[]>(() => [{ ...emptyRow(), barcode: params.get('barcode') ?? '' }])
  const [files, setFiles] = useState<File[]>([])
  const [meta, setMeta] = useState<ProductsMeta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    api<ProductsMeta>('/api/products/meta').then(setMeta).catch(() => {})
  }, [])

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const variants = []
    for (const r of rows) {
      if (!r.size.trim()) return setError(t('product.needSize'))
      const price = parseMoney(r.price)
      const cost = r.cost.trim() ? parseMoney(r.cost) : 0
      if (price === null || cost === null) return setError(t('product.badMoney'))
      variants.push({
        size: r.size.trim(),
        barcode: r.barcode.trim() || null,
        price_minor: price,
        cost_minor: showCost ? cost : 0,
        stock: Math.max(0, parseInt(r.qty, 10) || 0),
      })
    }
    setBusy(t('product.saving'))
    let created: Product | null = null
    try {
      created = await api<Product>('/api/products', {
        method: 'POST',
        body: JSON.stringify({ name, brand, category, description, variants }),
      })
      if (files.length) {
        setBusy(t('product.photosUploading', { done: 0, total: files.length }))
        await uploadPhotos(created.id, files, (done) =>
          setBusy(t('product.photosUploading', { done, total: files.length })),
        )
      }
      // Товар заводили из прихода — возвращаемся в приход и добавляем его туда
      const back = params.get('back') === 'purchase' && created.variants[0]
      navigate(back ? `/purchases/new?add=${encodeURIComponent(created.variants[0].barcode)}` : `/stock/${created.id}`, { replace: true })
    } catch (err) {
      // Товар уже создан, а фото не загрузилось — открываем карточку, там можно добавить снова
      if (created) navigate(`/stock/${created.id}`, { replace: true })
      else setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="page">
      <Button variant="ghost" className="page-back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" size={20} />
        {t('stock.title')}
      </Button>
      <header className="page-header" style={{ marginTop: 0 }}>
        <h1 className="page-title">{t('product.new')}</h1>
      </header>

      <form className="stack" onSubmit={submit} noValidate>
        <section className="stack">
          <h2 className="section-title" style={{ padding: 0 }}>{t('product.photos')}</h2>
          <div className="photo-strip">
            {previews.map((src, i) => (
              <div key={src} className="pimg" style={{ position: 'relative' }}>
                <img src={src} alt="" className="loaded" />
                <button type="button" className="icon-btn gallery-del" style={{ top: 2, right: 2 }}
                  onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))} aria-label={t('product.deletePhoto')}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {files.length < 10 && (
              <label className="gallery-add">
                <Icon name="camera" size={24} />
                <span>{t('product.addPhoto')}</span>
                <input type="file" accept="image/*" multiple aria-label={t('product.addPhoto')}
                  onChange={(e) => { const list = Array.from(e.target.files ?? []); setFiles((fs) => [...fs, ...list].slice(0, 10)); e.target.value = '' }} />
              </label>
            )}
          </div>
        </section>

        <TextField label={t('product.name')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        <div className="grid-2">
          <TextField label={t('product.brand')} value={brand} list="brands" autoComplete="off" onChange={(e) => setBrand(e.target.value)} />
          <TextField label={t('product.category')} value={category} list="categories" autoComplete="off" onChange={(e) => setCategory(e.target.value)} />
        </div>
        <MetaLists meta={meta} />

        <h2 className="section-title" style={{ padding: 'var(--s-2) 0 0' }}>{t('product.sizes')}</h2>
        {rows.map((r) => (
          <div key={r.key} className="size-card">
            <div className="grid-2">
              <TextField label={t('product.size')} value={r.size} inputMode="decimal" onChange={(e) => update(r.key, { size: e.target.value })} />
              <TextField label={t('product.qty')} value={r.qty} inputMode="numeric" pattern="[0-9]*" onChange={(e) => update(r.key, { qty: e.target.value.replace(/\D/g, '') })} />
            </div>
            <div className="grid-2">
              <TextField label={t('product.price')} value={r.price} inputMode="decimal" onChange={(e) => update(r.key, { price: e.target.value })} />
              {showCost && (
                <TextField label={t('product.cost')} value={r.cost} inputMode="decimal" onChange={(e) => update(r.key, { cost: e.target.value })} />
              )}
            </div>
            <TextField label={t('product.barcode')} value={r.barcode} inputMode="numeric" className="input mono"
              hint={t('product.barcodeAuto')}
              onChange={(e) => update(r.key, { barcode: e.target.value.replace(/[^0-9A-Za-z-]/g, '') })} />
            {rows.length > 1 && (
              <Button type="button" variant="ghost" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                <Icon name="trash" size={18} />
                {t('product.removeRow')}
              </Button>
            )}
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => setRows((rs) => [...rs, emptyRow(rs[rs.length - 1])])}>
          <Icon name="plus" size={20} />
          {t('product.addSize')}
        </Button>

        <TextArea label={t('product.description')} value={description} onChange={setDescription} />

        {error && <Alert>{error}</Alert>}
        <div className="sticky-save">
          <Button type="submit" size="lg" block loading={!!busy} disabled={!name.trim()}>
            {busy ?? t('product.create')}
          </Button>
        </div>
      </form>
    </main>
  )
}
