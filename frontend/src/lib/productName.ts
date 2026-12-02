// Название товара без повтора бренда: если название уже начинается с бренда
// («Nike Air Jordan 1», бренд «Nike»), бренд второй раз не дописываем.

type Named = { brand: string; name: string }

/** Название без бренда в начале: «Nike Air Max» + «Nike» → «Air Max». */
export function modelName({ brand, name }: Named): string {
  const b = brand.trim()
  const n = name.trim()
  if (!b || n.length <= b.length) return n
  if (n.slice(0, b.length).toLocaleLowerCase() !== b.toLocaleLowerCase()) return n
  const rest = n.slice(b.length)
  // Только целое слово: «Nike» не отрезаем от «Nikeland»
  if (!/^[\s\-–—·,]/.test(rest)) return n
  return rest.replace(/^[\s\-–—·,]+/, '') || n
}

/** Бренд + название, без повтора: «Nike Air Max». */
export function fullName(p: Named): string {
  const b = p.brand.trim()
  const m = modelName(p)
  if (!b || m.toLocaleLowerCase() === b.toLocaleLowerCase()) return m
  return `${b} ${m}`
}
