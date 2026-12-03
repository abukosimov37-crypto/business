import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import type { Product, Variant } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { useI18n, type MessageKey } from '../i18n'
import { Icon } from '../components/Icon'
import { Alert, Button, TextField, useErrorText } from '../components/ui'
import { ProductImage } from '../components/product'
import { formatMoney, moneyInput, parseMoney } from '../lib/money'
import { beep, startScanner, type ScanHandle } from '../lib/scanner'
import { sellNow, type SellOutcome } from '../api/sales'
import { findOffline } from '../offline/queue'
import { PaymentPicker, initialPay, rememberMethod, type PayState } from '../components/PaymentPicker'
import { ModeSwitch, OrderMode, ScanToast, type Toast } from './ScanModes'
import { MODE_KEY, errorBeep, useModes, type ScanMode } from './scanModeConfig'

type Found = { variant: Variant; product: Product; offline?: boolean }
type State =
  | { kind: 'idle' }
  | { kind: 'loading'; code: string }
  | { kind: 'found'; code: string; data: Found }
  | { kind: 'missing'; code: string; offline?: boolean }
  | { kind: 'sold'; data: Found; sale: SellOutcome }
  | { kind: 'error'; code: string; message: string }

const SOUND_KEY = 'scanner.sound'
const RECEIVE_REASON = 'Приёмка товара (сканер)'
const RECEIVE_UNDO = 'Отмена приёмки (сканер)'
const LOW = 2

export default function Scanner() {
  const { t } = useI18n()
  const { can } = useAuth()
  const videoRef = useRef<HTMLVideoElement>(null)
  const handle = useRef<ScanHandle | null>(null)
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 })
  const [camera, setCamera] = useState<'starting' | 'on' | 'denied' | 'unavailable'>('starting')
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [manual, setManual] = useState(false)
  const [sound, setSound] = useState(() => {
    try {
      return localStorage.getItem(SOUND_KEY) !== 'off'
    } catch {
      return true
    }
  })
  const allowed = useModes()
  const [params, setParams] = useSearchParams()
  const urlMode = params.get('mode') as ScanMode | null
  const [mode, setModeState] = useState<ScanMode>(() => {
    let saved: string | null = null
    try { saved = localStorage.getItem(MODE_KEY) } catch { /* ignore */ }
    const want = (urlMode ?? saved ?? 'sell') as ScanMode
    return allowed.includes(want) ? want : (allowed[0] ?? 'sell')
  })
  const orderId = mode === 'order' && params.get('order') ? Number(params.get('order')) : null
  const [toast, setToast] = useState<Toast | null>(null)
  const orderScan = useRef<((code: string) => void) | null>(null)
  const registerOrderScan = useCallback((fn: ((code: string) => void) | null) => { orderScan.current = fn }, [])
  const modeRef = useRef(mode)
  modeRef.current = mode

  function setMode(m: ScanMode) {
    try { localStorage.setItem(MODE_KEY, m) } catch { /* ignore */ }
    setModeState(m)
    setToast(null)
    setState({ kind: 'idle' })
    setParams(m === 'sell' ? {} : { mode: m }, { replace: true })
  }
  const setOrder = useCallback((id: number | null) => {
    setParams(id ? { mode: 'order', order: String(id) } : { mode: 'order' }, { replace: true })
  }, [setParams])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), toast.actions ? 6000 : 3000)
    return () => clearTimeout(id)
  }, [toast])

  const busy = state.kind !== 'idle'
  const busyRef = useRef(busy)
  busyRef.current = busy
  const soundRef = useRef(sound)
  soundRef.current = sound

  const lookup = useCallback(async (raw: string) => {
    const code = raw.trim()
    if (!code) return
    setState({ kind: 'loading', code })
    try {
      const data = await api<Found>(`/api/variants/by-barcode/${encodeURIComponent(code)}`)
      setState({ kind: 'found', code, data })
    } catch (e) {
      if (e instanceof ApiError && e.code === 'barcode_not_found') setState({ kind: 'missing', code })
      else if (e instanceof ApiError && e.code === 'network') {
        // Нет сети — ищем в справочнике, сохранённом на телефоне
        const local = await findOffline(code)
        if (local) setState({ kind: 'found', code, data: { ...local, offline: true } })
        else setState({ kind: 'missing', code, offline: true })
      } else setState({ kind: 'error', code, message: e instanceof ApiError ? e.code : 'unknown' })
    }
  }, [])

  // Приёмка: каждый скан — +1 на склад. Новый штрихкод — сразу добавить товар (он появится на сайте)
  const receive = useCallback(async (code: string) => {
    try {
      const data = await api<Found>(`/api/variants/by-barcode/${encodeURIComponent(code)}`)
      const r = await api<{ stock: number }>(`/api/variants/${data.variant.id}/adjust`, {
        method: 'POST', body: JSON.stringify({ delta: 1, reason: RECEIVE_REASON }),
      })
      const undo = async () => {
        try {
          const u = await api<{ stock: number }>(`/api/variants/${data.variant.id}/adjust`, {
            method: 'POST', body: JSON.stringify({ delta: -1, reason: RECEIVE_UNDO }),
          })
          setToast({ tone: 'info', title: t('scan.recv.undone'), sub: t('scan.recv.stock', { n: u.stock }) })
        } catch (e) {
          setToast({ tone: 'err', title: e instanceof ApiError ? e.code : 'error' })
        }
      }
      const publish = async () => {
        try {
          await api(`/api/products/${data.product.id}`, { method: 'PATCH', body: JSON.stringify({ is_published: true }) })
          setToast({ tone: 'ok', title: t('scan.recv.published') })
        } catch (e) {
          setToast({ tone: 'err', title: e instanceof ApiError ? e.code : 'error' })
        }
      }
      const hidden = !data.product.is_published || data.product.archived
      setToast({
        tone: 'ok',
        title: `+1 · ${data.product.name} · ${data.variant.size}`,
        sub: t('scan.recv.stock', { n: r.stock }) + (hidden ? ` · ${t('scan.recv.hidden')}` : ''),
        actions: [
          { label: t('scan.recv.undo'), run: undo },
          ...(hidden && !data.product.archived ? [{ label: t('scan.recv.publish'), run: publish }] : []),
        ],
      })
    } catch (e) {
      if (e instanceof ApiError && e.code === 'barcode_not_found') setState({ kind: 'missing', code })
      else {
        if (soundRef.current) errorBeep()
        setToast({ tone: 'err', title: e instanceof ApiError && e.code === 'network' ? t('scan.recv.offline') : t('scan.recv.failed'), sub: code })
      }
    }
  }, [t])

  const onCode = useCallback(
    (code: string) => {
      const now = Date.now()
      // Пока открыта карточка — новые сканы игнорируем; один и тот же код — не чаще раза в 2 с
      if (busyRef.current || (code === last.current.code && now - last.current.at < 2000)) return
      last.current = { code, at: now }
      if (modeRef.current === 'order') return orderScan.current?.(code) // звук — внутри (ошибка звучит иначе)
      if (soundRef.current) beep()
      if (modeRef.current === 'receive') receive(code)
      else lookup(code)
    },
    [lookup, receive],
  )

  useEffect(() => {
    let cancelled = false
    const video = videoRef.current
    if (!video) return
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('unavailable')
      return
    }
    startScanner(video, onCode)
      .then((h) => {
        if (cancelled) h.stop()
        else {
          handle.current = h
          setCamera('on')
        }
      })
      .catch((e: unknown) => {
        const name = (e as { name?: string })?.name
        setCamera(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      })
    return () => {
      cancelled = true
      handle.current?.stop()
      handle.current = null
    }
  }, [onCode])

  const reset = () => {
    last.current = { code: '', at: Date.now() }
    setState({ kind: 'idle' })
  }

  function toggleSound() {
    setSound((s) => {
      try {
        localStorage.setItem(SOUND_KEY, s ? 'off' : 'on')
      } catch {
        /* ignore */
      }
      return !s
    })
  }

  return (
    <main className="scanner">
      <video ref={videoRef} className="scanner-video" muted playsInline autoPlay aria-hidden="true" />
      {camera !== 'denied' && camera !== 'unavailable' && (
        <div className="scanner-shade" aria-hidden="true">
          <div className={`scanner-frame${camera === 'on' && !busy ? ' scanning' : ''}`}>
            <span className="scanner-line" />
          </div>
        </div>
      )}

      <header className="scanner-top">
        <h1 className="scanner-title">{t('nav.scanner')}</h1>
        <div className="scanner-tools">
          {can('sale.create') && (
            <Link to="/sales" className="glass-btn" aria-label={t('sales.today')}>
              <Icon name="receipt" size={22} />
            </Link>
          )}
          <button type="button" className="glass-btn" onClick={toggleSound} aria-label={sound ? t('scanner.soundOff') : t('scanner.soundOn')} aria-pressed={sound}>
            <Icon name={sound ? 'sound' : 'soundOff'} size={22} />
          </button>
          <button type="button" className="glass-btn" onClick={() => setManual(true)} aria-label={t('scanner.manual')}>
            <Icon name="keyboard" size={22} />
          </button>
        </div>
      </header>

      <ModeSwitch mode={mode} onChange={setMode} />

      {camera !== 'on' && !busy && (
        <div className="scanner-msg">
          {camera === 'starting' && <p>{t('scanner.starting')}</p>}
          {camera === 'denied' && (
            <>
              <p className="scanner-msg-title">{t('scanner.denied')}</p>
              <p>{t('scanner.deniedHint')}</p>
            </>
          )}
          {camera === 'unavailable' && <p className="scanner-msg-title">{t('scanner.unavailable')}</p>}
          {camera !== 'starting' && (
            <Button size="lg" onClick={() => setManual(true)}>
              <Icon name="keyboard" size={20} />
              {t('scanner.manual')}
            </Button>
          )}
        </div>
      )}
      {camera === 'on' && !busy && mode !== 'order' && !toast && (
        <p className="scanner-hint">{mode === 'receive' ? t('scan.recv.hint') : t('scanner.hint')}</p>
      )}
      {mode !== 'order' && <ScanToast toast={toast} />}
      {mode === 'order' && <OrderMode orderId={orderId} onOrder={setOrder} register={registerOrderScan} sound={sound} />}

      {manual && <ManualEntry onClose={() => setManual(false)} onSubmit={(c) => { setManual(false); last.current = { code: '', at: 0 }; onCode(c) }} />}

      {state.kind !== 'idle' && (
        <ResultSheet state={state} receiveMode={mode === 'receive'} onClose={reset} onSold={(data, sale) => setState({ kind: 'sold', data, sale })} onSwitch={(data) => setState({ kind: 'found', code: data.variant.barcode, data })} />
      )}
    </main>
  )
}

function ManualEntry({ onClose, onSubmit }: { onClose: () => void; onSubmit: (code: string) => void }) {
  const { t } = useI18n()
  const [code, setCode] = useState('')
  // Портал в body: карточка должна быть поверх панели вкладок
  return createPortal(
    <div className="result-backdrop" onClick={onClose}>
      <form className="result-sheet" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (code.trim()) onSubmit(code.trim()) }}>
        <div className="sheet-grabber" />
        <h2 className="sheet-title" style={{ marginBottom: 'var(--s-4)' }}>{t('scanner.manual')}</h2>
        <div className="stack">
          <TextField label={t('product.barcode')} value={code} inputMode="numeric" autoFocus className="input mono"
            onChange={(e) => setCode(e.target.value.replace(/[^0-9A-Za-z-]/g, ''))} />
          <Button type="submit" size="lg" block disabled={!code.trim()}>
            {t('scanner.find')}
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

function ResultSheet({
  state,
  receiveMode = false,
  onClose,
  onSold,
  onSwitch,
}: {
  state: Exclude<State, { kind: 'idle' }>
  receiveMode?: boolean
  onClose: () => void
  onSold: (data: Found, sale: SellOutcome) => void
  onSwitch: (data: Found) => void
}) {
  const { t } = useI18n()
  const { can, me } = useAuth()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const [priceEdit, setPriceEdit] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selling, setSelling] = useState(false)
  const [pay, setPay] = useState<PayState>(initialPay)

  useEffect(() => {
    setPriceEdit(null)
    setError(null)
  }, [state])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function sell(data: Found, e?: FormEvent) {
    e?.preventDefault()
    setError(null)
    let price: number | undefined
    if (priceEdit !== null) {
      const p = parseMoney(priceEdit)
      if (p === null) return setError(t('product.badMoney'))
      price = p
    }
    let payment: Parameters<typeof sellNow>[4]
    if (pay.method === 'credit') {
      const pre = pay.prepaid.trim() ? parseMoney(pay.prepaid) : 0
      if (pre === null) return setError(t('product.badMoney'))
      payment = { method: 'credit', customer_name: pay.name, customer_phone: pay.phone, prepaid_minor: pre, prepaid_method: pay.prepaidMethod, due_date: pay.due, installments: pay.installments }
    } else payment = { method: pay.method }
    rememberMethod(pay.method)
    setSelling(true)
    try {
      const sale = await sellNow(me!.id, data.variant, data.product.name, price, payment)
      onSold({ ...data, variant: { ...data.variant, stock: data.variant.stock - 1 } }, sale)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSelling(false)
    }
  }

  let body
  if (state.kind === 'loading') {
    body = (
      <div className="result-row" aria-busy="true">
        <div className="skeleton result-photo" />
        <div className="stack" style={{ flex: 1, gap: 8 }}>
          <div className="skeleton" style={{ height: 20, width: '80%' }} />
          <div className="skeleton" style={{ height: 14, width: '40%' }} />
          <div className="skeleton" style={{ height: 26, width: '50%' }} />
        </div>
      </div>
    )
  } else if (state.kind === 'missing') {
    body = (
      <div className="stack">
        <div className="result-empty">
          <span className="empty-icon"><Icon name="search" size={30} /></span>
          <p className="empty-title">{state.offline ? t('offline.notInCache') : t('scanner.notFound')}</p>
          <p className="mono list-item-sub">{state.code}</p>
          {receiveMode && !state.offline && <p className="list-item-sub">{t('scan.recv.newHint')}</p>}
        </div>
        {can('product.edit') && !state.offline && (
          <Button size="lg" block onClick={() => navigate(`/stock/new?barcode=${encodeURIComponent(state.code)}${receiveMode ? '&back=scanner' : ''}`)}>
            <Icon name="plus" size={20} />
            {t('scanner.addToCatalog')}
          </Button>
        )}
        <Button variant="secondary" size="lg" block onClick={onClose}>{t('scanner.again')}</Button>
      </div>
    )
  } else if (state.kind === 'error') {
    body = (
      <div className="stack">
        <Alert>{errorText(new ApiError(0, state.message))}</Alert>
        <Button variant="secondary" size="lg" block onClick={onClose}>{t('scanner.again')}</Button>
      </div>
    )
  } else if (state.kind === 'sold') {
    const { data, sale } = state
    body = (
      <div className="stack">
        <div className="sold">
          <span className="sold-check" aria-hidden="true">
            <svg viewBox="0 0 52 52" width="72" height="72"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-15" /></svg>
          </span>
          <p className="sold-title" role="status">{sale.kind === 'queued' ? t('offline.soldQueued') : sale.sale.debt_minor ? t('pay.soldOnCredit') : t('scanner.sold')}</p>
          {sale.kind === 'online' && (
            <p className="list-item-sub">
              {sale.sale.payments.map((p) => `${t(`pay.${p.method}` as MessageKey)} ${formatMoney(p.amount_minor)}`).join(' · ')}
              {sale.sale.debt_minor > 0 && ` · ${t('pay.debtLeft', { sum: formatMoney(sale.sale.debt_minor) })}`}
            </p>
          )}
          {sale.kind === 'queued' && <p className="badge badge-warning">{t('offline.willSend')}</p>}
          <p className="list-item-sub">
            {data.product.name} · {data.variant.size} · <b className="money">{formatMoney(sale.kind === 'online' ? sale.sale.total_minor : sale.total_minor)}</b>
          </p>
          <p className="list-item-sub">{t('scanner.left', { n: Math.max(0, data.variant.stock) })}</p>
        </div>
        <Button size="lg" block onClick={onClose}>{t('scanner.next')}</Button>
      </div>
    )
  } else {
    const { variant: v, product: p } = state.data
    const out = v.stock <= 0
    const profit = v.cost_minor !== undefined ? v.price_minor - v.cost_minor : null
    const others = p.variants.filter((x) => x.id !== v.id)
    body = (
      <form className="stack" onSubmit={(e) => sell(state.data, e)}>
        <div className="result-row">
          <ProductImage src={p.photos[0]?.thumb_url} alt={p.name} className="result-photo" />
          <div className="result-info">
            <p className="result-name">{p.name}</p>
            <p className="list-item-sub">{[p.brand, `${t('product.size')} ${v.size}`].filter(Boolean).join(' · ')}</p>
            <p className="result-price money">{formatMoney(v.price_minor)}</p>
            {state.data.offline && <span className="badge badge-warning" style={{ alignSelf: 'flex-start' }}>{t('offline.fromCache')}</span>}
          </div>
        </div>
        <div className="result-stats">
          <div className={`stat${out ? ' stat-danger' : v.stock <= LOW ? ' stat-warning' : ''}`}>
            <span>{t('product.stockLeft')}</span>
            <b>{t('stock.pcs', { n: v.stock })}</b>
          </div>
          {v.cost_minor !== undefined && (
            <div className="stat">
              <span>{t('scanner.cost')}</span>
              <b>{formatMoney(v.cost_minor)}</b>
            </div>
          )}
          {profit !== null && (
            <div className="stat">
              <span>{t('product.profit')}</span>
              <b style={{ color: profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{profit >= 0 ? '+' : '−'}{formatMoney(Math.abs(profit))}</b>
            </div>
          )}
        </div>
        {out && <Alert>{t('scanner.outOfStock')}</Alert>}
        {others.length > 0 && (
          <div>
            <p className="field-label" style={{ marginBottom: 6 }}>{t('scanner.otherSizes')}</p>
            <div className="chips-row" style={{ margin: 0, padding: 0, flexWrap: 'wrap' }}>
              {others.map((o) => (
                <button key={o.id} type="button" className={`chip${o.stock === 0 ? ' size-out' : ''}`} onClick={() => onSwitch({ variant: o, product: p })}>
                  {o.size} · {o.stock}
                </button>
              ))}
            </div>
          </div>
        )}
        {can('sale.create') && !out && <PaymentPicker value={pay} onChange={setPay} />}
        {priceEdit !== null && (
          <TextField label={t('scanner.salePrice')} value={priceEdit} inputMode="decimal" autoFocus onChange={(e) => setPriceEdit(e.target.value)} />
        )}
        {error && <Alert>{error}</Alert>}
        {can('sale.create') ? (
          <Button type="submit" size="lg" block loading={selling} disabled={out} className="sell-btn">
            {pay.method === 'credit' ? t('pay.credit') : t('scanner.sell')} · {formatMoney(priceEdit !== null ? parseMoney(priceEdit) ?? v.price_minor : v.price_minor)}
          </Button>
        ) : (
          <Link to={`/stock/${p.id}`} className="btn btn-secondary btn-lg btn-block list-link">{t('scanner.openCard')}</Link>
        )}
        <div className="row">
          {can('sale.create') && can('sale.price_override') && priceEdit === null && !out && (
            <Button type="button" variant="ghost" onClick={() => setPriceEdit(moneyInput(v.price_minor))}>{t('scanner.changePrice')}</Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>{t('scanner.again')}</Button>
        </div>
      </form>
    )
  }

  return createPortal(
    <div className="result-backdrop" onClick={onClose}>
      <section className="result-sheet" role="dialog" aria-modal="true" aria-label={t('scanner.result')} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        {body}
      </section>
    </div>,
    document.body,
  )
}
