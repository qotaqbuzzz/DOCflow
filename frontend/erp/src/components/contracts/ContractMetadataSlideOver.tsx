import { useEffect, useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { SlideOver } from "@/components/ui/SlideOver"
import { Input } from "@/components/ui/Input"
import { Button } from "@/components/ui/Button"

interface ContractMetadataSlideOverProps {
  open: boolean
  contractId: string
  initial: {
    contract_number?: string | null
    contract_date?: string | null
    valid_from?: string | null
    valid_until?: string | null
  }
  onClose: () => void
  onSaved: () => void
}

export function ContractMetadataSlideOver({
  open,
  contractId,
  initial,
  onClose,
  onSaved,
}: ContractMetadataSlideOverProps) {
  const [contractNumber, setContractNumber] = useState(initial.contract_number ?? "")
  const [contractDate, setContractDate] = useState((initial.contract_date ?? "").slice(0, 10))
  const [validFrom, setValidFrom] = useState((initial.valid_from ?? "").slice(0, 10))
  const [validUntil, setValidUntil] = useState((initial.valid_until ?? "").slice(0, 10))

  useEffect(() => {
    if (!open) return
    setContractNumber(initial.contract_number ?? "")
    setContractDate((initial.contract_date ?? "").slice(0, 10))
    setValidFrom((initial.valid_from ?? "").slice(0, 10))
    setValidUntil((initial.valid_until ?? "").slice(0, 10))
  }, [open, initial])

  const save = useMutation({
    mutationFn: () =>
      api.patchContract(contractId, {
        contract_number: contractNumber || null,
        contract_date: contractDate || null,
        valid_from: validFrom || null,
        valid_until: validUntil || null,
      }),
    onSuccess: () => {
      onSaved()
      onClose()
    },
    onError: (err) => {
      window.alert(err instanceof Error ? err.message : "Не удалось сохранить")
    },
  })

  return (
    <SlideOver open={open} onClose={onClose} title="Редактировать договор" description="Метаданные реестра" width="md">
      <div className="space-y-4">
        <Input label="Номер договора" value={contractNumber} onChange={(e) => setContractNumber(e.target.value)} />
        <Input label="Дата договора" type="date" value={contractDate} onChange={(e) => setContractDate(e.target.value)} />
        <Input label="Действует с" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        <Input label="Действует до" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Отмена</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Сохранить</Button>
        </div>
      </div>
    </SlideOver>
  )
}
