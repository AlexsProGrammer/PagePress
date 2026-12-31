import type { ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { EmptyState } from './EmptyState';
import { ListSkeleton } from './Skeleton';

export interface Column<Row> {
  id: string;
  /** Leave empty for a column of buttons; `label` names it for screen readers */
  header?: string;
  label?: string;
  cell: (row: Row) => ReactNode;
  className?: string;
}

interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  loading?: boolean;
  empty: string;
}

/** A table with its loading and empty states. A wide table scrolls inside itself, not the page */
export function DataTable<Row>({ columns, rows, rowKey, loading, empty }: DataTableProps<Row>) {
  if (loading) return <ListSkeleton />;
  if (rows.length === 0) return <EmptyState title={empty} />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column.id} className={column.className}>
              {column.header ?? <span className="sr-only">{column.label}</span>}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={rowKey(row)}>
            {columns.map((column) => (
              <TableCell key={column.id} className={cn(column.className)}>{column.cell(row)}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
