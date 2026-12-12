// lib/db/read-all-pages.ts , read a bounded number of .range() pages and hand the caller the
// rows PLUS the read error / truncation, so a cron can push them into `errors` instead of
// silently working on a partial list (the failure shape of a bare `{ data }` + `.limit(100)`).
//
// The caller's query MUST have a stable `.order(...)` (ending in a unique column) and must read
// every page BEFORE it mutates rows, or the offsets shift under it.

export interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export interface ReadAllPages<T> {
  rows: T[];
  /** Message of the first failed page (rows read before it are still returned), else null. */
  error: string | null;
  /** True when maxPages full pages came back, so more rows may exist beyond the bound. */
  truncated: boolean;
}

export async function readAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  { pageSize = 100, maxPages = 5 }: { pageSize?: number; maxPages?: number } = {},
): Promise<ReadAllPages<T>> {
  const rows: T[] = [];
  for (let i = 0; i < maxPages; i++) {
    const { data, error } = await page(i * pageSize, i * pageSize + pageSize - 1);
    if (error) return { rows, error: error.message, truncated: false };
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < pageSize) return { rows, error: null, truncated: false };
  }
  return { rows, error: null, truncated: true };
}
