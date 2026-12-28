import { AuthUser, Company } from '@/lib/api';
import { getCached } from '@/lib/cache';

export function resolveCompanyName(
  user: AuthUser | null,
  activeCompanyId: string,
): string {
  if (!user || !activeCompanyId) return '';
  const cachedCompanies = getCached<Company[]>(
    `companies:${user.id}`,
    5 * 60_000,
  );
  const list = cachedCompanies ?? user.companies;
  return list.find((c) => c.id === activeCompanyId)?.name ?? '';
}

export function sanitizeFileName(value: string): string {
  return value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ');
}

export function downloadCsv(
  filename: string,
  rows: Array<Array<string | number>>,
): void {
  const csvBody = rows
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
        .join(','),
    )
    .join('\n');

  // Include UTF-8 BOM so Excel renders currency symbols cleanly
  const blob = new Blob([`\uFEFF${csvBody}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
