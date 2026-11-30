/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useId, useState } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon'
import { useI18n } from '../i18n'
import { ApiError } from '../api/client'
import type { MessageKey } from '../i18n'

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'md' | 'lg'
  block?: boolean
  loading?: boolean
}

export function Button({
  variant = 'primary',
  size = 'md',
  block,
  loading,
  className = '',
  children,
  disabled,
  ...rest
}: BtnProps) {
  const cls = ['btn', `btn-${variant}`, size === 'lg' && 'btn-lg', block && 'btn-block', className]
    .filter(Boolean)
    .join(' ')
  return (
    <button className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spinner" aria-hidden="true" /> : children}
    </button>
  )
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }

export function TextField({ label, hint, type = 'text', ...rest }: FieldProps) {
  const id = useId()
  const { t } = useI18n()
  const [show, setShow] = useState(false)
  const isPassword = type === 'password'
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="input-wrap">
        <input
          id={id}
          className="input"
          type={isPassword && show ? 'text' : type}
          aria-describedby={hint ? `${id}-hint` : undefined}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            className="input-action"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? t('login.hidePassword') : t('login.showPassword')}
          >
            <Icon name={show ? 'eyeOff' : 'eye'} size={22} />
          </button>
        )}
      </div>
      {hint && (
        <span className="field-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  )
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }

export function SelectField({ label, children, ...rest }: SelectProps) {
  const id = useId()
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="select" {...rest}>
        {children}
      </select>
    </div>
  )
}

export function Switch({
  label,
  checked,
  onChange,
  disabled,
  hideLabel,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  /** подпись только для экранного диктора (видимая подпись стоит рядом) */
  hideLabel?: boolean
}) {
  const id = useId()
  return (
    <div className="switch-row">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <span className="switch">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span />
      </span>
    </div>
  )
}

export function Alert({ kind = 'danger', children }: { kind?: 'danger' | 'success'; children: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === 'danger' ? 'alert' : 'status'}>
      <Icon name={kind === 'danger' ? 'alert' : 'check'} size={18} />
      <span>{children}</span>
    </div>
  )
}

export function EmptyState({ icon, title, text }: { icon: IconName; title: string; text?: string }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={34} />
      </div>
      <p className="empty-title">{title}</p>
      {text && <p>{text}</p>}
    </div>
  )
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useI18n()
  const titleId = useId()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])
  // Портал в body: шторка всегда поверх панели вкладок и анимаций страницы
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grabber" />
        <div className="sheet-header">
          <h2 className="sheet-title" id={titleId}>
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('users.cancel')}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('')
}

/** Текст ошибки для пользователя по коду сервера */
export function useErrorText() {
  const { t } = useI18n()
  return useCallback((e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === 'too_many_attempts')
        return t('error.too_many_attempts', { minutes: Number(e.data.retry_minutes ?? 15) })
      const key = `error.${e.code}` as MessageKey
      const vars = Object.fromEntries(
        Object.entries(e.data).filter(([, v]) => typeof v === 'string' || typeof v === 'number'),
      ) as Record<string, string | number>
      const text = t(key, vars)
      return text === key ? t('error.unknown') : text
    }
    return t('error.unknown')
  }, [t])
}
