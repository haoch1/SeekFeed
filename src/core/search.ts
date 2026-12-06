import type { SearchMode } from './types';

function escapeSqlLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

export function normalizeSearchQuery(raw?: string | null): string {
  if (!raw) return '';
  return raw.trim().slice(0, 200);
}

export function buildSqlSearchPredicate(
  rawQuery: string,
  mode: SearchMode,
  alias = 'p'
): { sql: string; params: string[] } | null {
  const query = normalizeSearchQuery(rawQuery);
  if (!query) return null;

  const terms = query.split(/\s+/).filter(Boolean).slice(0, 8);
  if (terms.length === 0) return null;

  const titleCol = `${alias}.title`;
  const memoCol = `${alias}.memo`;
  const creatorCol = `${alias}.creator`;

  if (mode === 'fuzzy') {
    const clauses: string[] = [];
    const params: string[] = [];
    for (const term of terms) {
      const compact = term.slice(0, 24);
      const pattern = `%${Array.from(compact).map(escapeSqlLike).join('%')}%`;
      clauses.push(
        `(${titleCol} LIKE ? ESCAPE '\\' OR ${memoCol} LIKE ? ESCAPE '\\' OR ${creatorCol} LIKE ? ESCAPE '\\')`
      );
      params.push(pattern, pattern, pattern);
    }
    return { sql: clauses.join(' AND '), params };
  }

  const clauses: string[] = [];
  const params: string[] = [];
  for (const term of terms) {
    const pattern = `%${escapeSqlLike(term)}%`;
    clauses.push(
      `(${titleCol} LIKE ? ESCAPE '\\' OR ${memoCol} LIKE ? ESCAPE '\\' OR ${creatorCol} LIKE ? ESCAPE '\\')`
    );
    params.push(pattern, pattern, pattern);
  }
  return { sql: clauses.join(' AND '), params };
}
