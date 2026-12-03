// Служебная страница /shop/alif-test (ссылок на неё нет): владелец на своём iPhone
// проверяет, какая схема открывает приложение Alif напрямую.
const SCHEMES = ['alifmobi://', 'alif://', 'alifmobile://', 'tj.alif.mobi://', 'alifbank://', 'alifpay://', 'alif-mobi://', 'mobi.alif://']

export default function AlifTest() {
  return (
    <article className="sf-wrap sf-legal">
      <h1 className="sf-h3">Проверка Alif</h1>
      <p>Нажимайте по очереди. Если открылось приложение Alif — запомните номер кнопки и вернитесь сюда. Если появилась ошибка «адрес недействителен» — нажмите «OK» и пробуйте следующую.</p>
      {SCHEMES.map((s, i) => (
        <a key={s} href={s} className="sf-btn sf-btn-light sf-btn-block">{i + 1}. {s}</a>
      ))}
    </article>
  )
}
