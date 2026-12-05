export interface Row {
  $id: string;
  $createdAt: string;
  $updatedAt: string;
  $permissions?: string[];
}

export interface Membership {
  $id: string;
  userId: string;
  roles: string[];
}

function query(method: string, attribute?: string, values?: unknown[]): string {
  return JSON.stringify({ method, attribute, values });
}

export const Query = {
  equal: (field: string, value: string | boolean | number | string[]) => query('equal', field, Array.isArray(value) ? value : [value]),
  isNull: (field: string) => query('isNull', field),
  orderDesc: (field: string) => query('orderDesc', field),
  limit: (count: number) => query('limit', undefined, [count]),
  cursorAfter: (id: string) => query('cursorAfter', undefined, [id]),
  select: (fields: string[]) => query('select', undefined, fields),
};
