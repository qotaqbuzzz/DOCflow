import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '@/lib/api'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableLoading, TableRow } from '@/components/ui/Table'
import { AlertTriangle } from 'lucide-react'

export default function ContractsExpiring() {
  const list = useQuery({ queryKey: ['contracts-expiring'], queryFn: () => api.getExpiringContracts() })

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-5 w-5 text-amber-600" />
        <h2 className="text-lg font-semibold text-slate-900">Договоры на завершении</h2>
      </div>
      <p className="text-sm text-slate-600">Договоры, срок действия которых истекает в ближайшие 30 дней.</p>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Номер</TableHead>
              <TableHead>Окончание</TableHead>
              <TableHead>Дней осталось</TableHead>
              <TableHead>Статус</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading ? <TableLoading colSpan={4} /> : !list.data?.items.length ? <TableEmpty colSpan={4} /> : list.data.items.map((c) => (
              <TableRow key={c.id}>
                <TableCell><Link to={`/contracts/${c.id}`} className="font-medium text-blue-700">{c.contract_number ?? c.id.slice(0, 8)}</Link></TableCell>
                <TableCell>{c.valid_until ?? '—'}</TableCell>
                <TableCell><Badge className={c.days_left != null && c.days_left < 7 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}>{c.days_left ?? '—'} дн.</Badge></TableCell>
                <TableCell>{c.status ?? '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Link to="/contracts"><Button variant="outline">← К реестру договоров</Button></Link>
    </div>
  )
}
