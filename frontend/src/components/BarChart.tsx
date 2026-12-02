import { useMemo, useState } from 'react'

export type Bar = { key: string; label: string; full?: string; value: number; detail: string }

/**
 * Одна серия столбиков: тонкие столбики, скругление 4px только сверху, 2px зазор,
 * сдержанная сетка, подсказка при наведении/нажатии. Подпись значения — только у
 * выбранного столбика. Таблица с теми же данными — рядом (переключатель в отчёте).
 */
export function BarChart({ bars, format, height = 180, label }: { bars: Bar[]; format: (v: number) => string; height?: number; label: string }) {
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(1, ...bars.map((b) => b.value))
  const ticks = useMemo(() => niceTicks(max), [max])
  const top = ticks[ticks.length - 1]
  const n = bars.length
  // подписи по оси X — не чаще, чем помещается (~7 штук)
  const every = Math.max(1, Math.ceil(n / 7))
  const a = active !== null ? bars[active] : null

  return (
    <figure className="chart" aria-label={label}>
      <div className="chart-tip" aria-live="polite" style={{ visibility: a ? 'visible' : 'hidden' }}>
        <b>{a ? a.full ?? a.label : '—'}</b>
        <span>{a ? a.detail : '—'}</span>
      </div>
      <div className="chart-plot" style={{ height }}>
        <div className="chart-grid" aria-hidden="true">
          {ticks.map((t) => (
            <div key={t} className="chart-gridline" style={{ bottom: `${(t / top) * 100}%` }}>
              <span>{format(t)}</span>
            </div>
          ))}
        </div>
        {/* Столбик = кнопка: зона нажатия на всю высоту, шире самого столбика */}
        <div className="chart-bars" role="list" aria-label={label}>
          {bars.map((b, i) => (
            <button
              key={b.key}
              type="button"
              role="listitem"
              className={`chart-col${active === i ? ' on' : ''}${active !== null && active !== i ? ' dim' : ''}`}
              aria-label={`${b.full ?? b.label}: ${b.detail}`}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive((x) => (x === i ? null : i))}
            >
              <span className="chart-bar" style={{ height: `${(b.value / top) * 100}%` }} />
            </button>
          ))}
        </div>
      </div>
      <div className="chart-x" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={b.key} style={{ visibility: i % every === 0 ? 'visible' : 'hidden' }}>{b.label}</span>
        ))}
      </div>
    </figure>
  )
}

/** «Круглые» деления оси: 0, шаг, 2 шага, … (3–4 линии) */
function niceTicks(max: number): number[] {
  const raw = max / 3
  const pow = 10 ** Math.floor(Math.log10(raw))
  // не меньше 1: целые величины (посетители) не дают делений 0,5 → повторяющихся «1»
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw)
  const out = []
  for (let v = step; v < max + step; v += step) out.push(Math.round(v))
  return out
}
