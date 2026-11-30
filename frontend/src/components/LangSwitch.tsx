import { useI18n, type Lang } from '../i18n'

/** Переключатель «Русский / Тоҷикӣ» */
export function LangSwitch({ compact }: { compact?: boolean }) {
  const { t, lang, setLang } = useI18n()
  const langs: Lang[] = ['ru', 'tg']
  return (
    <div className={`lang-switch${compact ? ' lang-compact' : ''}`} role="radiogroup" aria-label={t('lang.title')}>
      {langs.map((l) => (
        <button key={l} type="button" role="radio" aria-checked={lang === l} lang={l}
          className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>
          {compact ? (l === 'ru' ? 'RU' : 'TJ') : t(`lang.${l}`)}
        </button>
      ))}
    </div>
  )
}
