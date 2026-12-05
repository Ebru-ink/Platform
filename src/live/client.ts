import { api } from './api.ts';
import type { Membership, Row } from './records.ts';
export const account = {
  updateName: ({ name }: { name: string }) => api('/auth/account', 'PATCH', { name }),
};

export const tables = {
  getRow: <T extends Row>({ tableId, rowId }: { tableId: string; rowId: string }) =>
    api<T>('/rows/' + encodeURIComponent(tableId) + '/' + encodeURIComponent(rowId)),
  listRows: <T extends Row>({ tableId, queries }: { tableId: string; queries: string[] }): Promise<{ rows: T[] }> => {
    const search = new URLSearchParams(queries.map((q) => ['queries[]', q]));
    return api<{ rows: T[] }>('/rows/' + encodeURIComponent(tableId) + '?' + search);
  },
};

export const teams = {
  list: () => api<{ teams: Array<{ $id: string; name: string }> }>('/teams'),
  listMemberships: ({ teamId }: { teamId: string }) =>
    api<{ memberships: Membership[] }>('/teams/' + encodeURIComponent(teamId) + '/memberships'),
};
