import { FileOutput } from 'lucide-react'
import { PreviewZoomArea } from '@/components/documents/PreviewZoomArea'
import { cn } from '@/lib/utils'

interface TemplateTextPreviewProps {
  text: string
  className?: string
  fill?: boolean
}

export function TemplateTextPreview({ text, className, fill }: TemplateTextPreviewProps) {
  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50',
        fill && 'h-full',
        className,
      )}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-4 py-3">
        <FileOutput className="h-4 w-4 text-slate-500" />
        <span className="text-sm font-semibold text-slate-800">Template preview</span>
      </div>
      <PreviewZoomArea cacheKey={text.slice(0, 64)} className="min-h-0 flex-1">
        <pre className="whitespace-pre-wrap p-4 font-mono text-xs leading-relaxed text-slate-700">
          {text || 'Заполните поля анкеты…'}
        </pre>
      </PreviewZoomArea>
    </div>
  )
}
