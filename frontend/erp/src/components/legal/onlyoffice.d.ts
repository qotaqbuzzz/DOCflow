export interface OnlyOfficeEditorConfig {
  documentServerUrl: string
  config: Record<string, unknown>
}

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (placeholderId: string, config: Record<string, unknown>) => { destroyEditor?: () => void }
    }
  }
}

export {}
