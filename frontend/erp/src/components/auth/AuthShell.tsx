import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FileCheck, Scale, Shield } from 'lucide-react'

interface AuthShellProps {
  title: string
  subtitle: string
  children: ReactNode
  footer?: ReactNode
}

const features = [
  {
    icon: FileCheck,
    title: 'Согласование договоров',
    text: 'Маршруты согласования и контроль статусов документов',
  },
  {
    icon: Scale,
    title: 'OCR и извлечение полей',
    text: 'Автоматическое распознавание и проверка реквизитов',
  },
  {
    icon: Shield,
    title: 'Реестр и аудит',
    text: 'Единый реестр договоров с историей изменений',
  },
]

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-[420px] shrink-0 flex-col justify-between bg-slate-900 p-10 text-white lg:flex">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">Документооборот</p>
              <p className="text-xs text-slate-400">Согласования и реестр договоров</p>
            </div>
          </div>
          <ul className="mt-12 space-y-6">
            {features.map(({ icon: Icon, title: featureTitle, text }) => (
              <li key={featureTitle} className="flex gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-800">
                  <Icon className="h-4 w-4 text-blue-400" />
                </div>
                <div>
                  <p className="text-sm font-medium">{featureTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-slate-500">Для компаний Казахстана · B2B</p>
      </aside>

      <main className="flex flex-1 flex-col">
        <header className="border-b border-slate-200 bg-white px-6 py-4 lg:hidden">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-blue-600" />
            <span className="text-sm font-semibold text-slate-900">Документооборот</span>
          </div>
        </header>

        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md">
            <div className="mb-8">
              <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
              <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
            </div>
            {children}
            {footer && <div className="mt-6 text-center text-sm text-slate-500">{footer}</div>}
          </div>
        </div>
      </main>
    </div>
  )
}

export function AuthFooterLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="font-medium text-blue-600 hover:text-blue-700 hover:underline">
      {children}
    </Link>
  )
}
