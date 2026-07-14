import { type FormEvent, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { api, ApiError } from '@/lib/api'
import { isAuthenticated, setAuthToken } from '@/lib/auth'
import { AuthFooterLink, AuthShell } from '@/components/auth/AuthShell'
import { FormField } from '@/components/auth/FormField'
import { PasswordInput } from '@/components/auth/PasswordInput'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'

const INDUSTRY_OPTIONS = [
  { value: 'trade', label: 'Торговля' },
  { value: 'services', label: 'Услуги' },
  { value: 'manufacturing', label: 'Производство' },
  { value: 'other', label: 'Другое' },
]

export default function Register() {
  const navigate = useNavigate()
  const [bin, setBin] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [industry, setIndustry] = useState('trade')
  const [adminFullName, setAdminFullName] = useState('')
  const [adminEmail, setAdminEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)

  if (isAuthenticated()) {
    return <Navigate to="/contracts" replace />
  }

  const binDigits = bin.replace(/\D/g, '')

  const validate = () => {
    const next: Record<string, string> = {}
    if (binDigits.length !== 12) next.bin = 'БИН должен содержать 12 цифр'
    if (organizationName.trim().length < 2) next.organizationName = 'Укажите наименование организации'
    if (adminFullName.trim().length < 2) next.adminFullName = 'Укажите ФИО администратора'
    if (!adminEmail.includes('@')) next.adminEmail = 'Укажите корректный email'
    if (password.length < 6) next.password = 'Пароль должен быть не короче 6 символов'
    if (password !== confirmPassword) next.confirmPassword = 'Пароли не совпадают'
    setFieldErrors(next)
    return Object.keys(next).length === 0
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!validate()) return
    setLoading(true)
    try {
      const res = await api.register({
        bin: binDigits,
        organization_name: organizationName.trim(),
        industry: industry || undefined,
        admin_full_name: adminFullName.trim(),
        admin_email: adminEmail.trim(),
        password,
      })
      setAuthToken(res.access_token)
      navigate('/contracts', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось зарегистрировать организацию')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Регистрация организации"
      subtitle="Создайте компанию и учётную запись администратора"
      footer={
        <>
          Уже есть аккаунт? <AuthFooterLink to="/login">Войти</AuthFooterLink>
        </>
      }
    >
      <form className="space-y-6" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {error}
          </div>
        )}

        <section className="space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Организация</h2>
          <FormField
            label="БИН"
            htmlFor="bin"
            hint={`${binDigits.length}/12 цифр`}
            error={fieldErrors.bin}
          >
            <Input
              id="bin"
              className="font-mono"
              placeholder="123456789012"
              inputMode="numeric"
              value={bin}
              onChange={(e) => setBin(e.target.value.replace(/\D/g, '').slice(0, 12))}
              maxLength={12}
              required
            />
          </FormField>
          <FormField label="Наименование" htmlFor="org-name" error={fieldErrors.organizationName}>
            <Input
              id="org-name"
              placeholder="ТОО «Новая компания»"
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              required
            />
          </FormField>
          <Select
            label="Отрасль"
            options={INDUSTRY_OPTIONS}
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
          />
        </section>

        <section className="space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Администратор</h2>
          <FormField label="ФИО" htmlFor="admin-name" error={fieldErrors.adminFullName}>
            <Input
              id="admin-name"
              placeholder="Иван Иванов"
              value={adminFullName}
              onChange={(e) => setAdminFullName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Email" htmlFor="admin-email" error={fieldErrors.adminEmail}>
            <Input
              id="admin-email"
              type="email"
              autoComplete="email"
              placeholder="admin@company.kz"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Пароль" htmlFor="password" error={fieldErrors.password}>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              placeholder="Минимум 6 символов"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Подтверждение пароля" htmlFor="confirm-password" error={fieldErrors.confirmPassword}>
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </FormField>
        </section>

        <Button type="submit" className="w-full" size="lg" loading={loading}>
          Создать организацию и войти
        </Button>
      </form>
    </AuthShell>
  )
}
