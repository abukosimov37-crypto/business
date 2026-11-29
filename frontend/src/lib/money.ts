// Деньги на сервере — целые дирамы (1 сомони = 100 дирам).
// В интерфейсе — сомони с запятой; на сервер уходит только целое число.

const fmt = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

/** 45000 → «450 смн», 45050 → «450,5 смн» */
export function formatMoney(minor: number, currency = 'смн'): string {
  return `${fmt.format(minor / 100)}\u00a0${currency}` // неразрывный пробел
}

/** «450,50» / «450.5» / «1 200» → 45050 / 45050 / 120000; ошибка ввода → null */
export function parseMoney(input: string): number | null {
  const s = input.replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2))
}

/** 45050 → «450,50» для поля ввода */
export function moneyInput(minor: number): string {
  const whole = Math.floor(minor / 100)
  const frac = minor % 100
  return frac ? `${whole},${String(frac).padStart(2, '0')}` : String(whole)
}
