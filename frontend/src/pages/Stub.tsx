import { EmptyState } from '../components/ui'
import type { IconName } from '../components/Icon'
import { useI18n, type MessageKey } from '../i18n'

// Временные экраны: будут заменены на следующих этапах
export default function Stub({ title, text, icon }: { title: MessageKey; text: MessageKey; icon: IconName }) {
  const { t } = useI18n()
  return (
    <main className="page">
      <header className="page-header">
        <h1 className="page-title">{t(title)}</h1>
      </header>
      <div className="stub">
        <EmptyState icon={icon} title={t(text)} text={t('stub.hint')} />
      </div>
    </main>
  )
}
