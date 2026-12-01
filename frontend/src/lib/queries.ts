// Query keys and options shared by every screen, so mutations can invalidate
// exactly what they change.
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import * as api from "@/lib/api/endpoints";
import type { ActiveStatus, DocumentFilters, LoadFilters } from "@/lib/api/types";

const PAGE_SIZE = 50;

export const queries = {
  me: () => queryOptions({ queryKey: ["me"], queryFn: api.auth.me }),
  joinCode: () => queryOptions({ queryKey: ["join-code"], queryFn: api.organization.joinCode }),
  joinRequests: () =>
    queryOptions({ queryKey: ["join-requests"], queryFn: api.organization.joinRequests }),
  trucks: (status: ActiveStatus) =>
    queryOptions({ queryKey: ["trucks", status], queryFn: () => api.trucks.list(status) }),
  drivers: (status: ActiveStatus) =>
    queryOptions({ queryKey: ["drivers", status], queryFn: () => api.drivers.list(status) }),
  ownDriver: () => queryOptions({ queryKey: ["drivers", "me"], queryFn: api.drivers.me }),
  // Every load query starts with "loads", so one invalidation refreshes them all.
  loadPages: (filters: LoadFilters) =>
    infiniteQueryOptions({
      queryKey: ["loads", "list", filters],
      queryFn: ({ pageParam }) => api.loads.list(filters, { limit: PAGE_SIZE, offset: pageParam }),
      initialPageParam: 0,
      getNextPageParam: (lastPage, pages) => {
        const loaded = pages.reduce((count, page) => count + page.items.length, 0);
        return loaded < lastPage.total ? loaded : undefined;
      },
    }),
  /** A small, unpaged lookup (duplicate and overlap warnings). */
  loadMatches: (filters: LoadFilters, enabled: boolean) =>
    queryOptions({
      queryKey: ["loads", "matches", filters],
      queryFn: () => api.loads.list(filters, { limit: 20, offset: 0 }),
      enabled,
    }),
  // Every document query starts with "documents".
  documents: (filters: DocumentFilters) =>
    queryOptions({ queryKey: ["documents", "list", filters], queryFn: () => api.documents.list(filters) }),
  document: (id: number) =>
    queryOptions({ queryKey: ["documents", "detail", id], queryFn: () => api.documents.get(id) }),
  load: (id: number) => queryOptions({ queryKey: ["loads", "detail", id], queryFn: () => api.loads.get(id) }),
  search: (q: string, limit: number) =>
    queryOptions({
      queryKey: ["search", q, limit],
      queryFn: () => api.search.query(q, limit),
      enabled: q.trim().length > 0,
      staleTime: 30_000,
    }),
};
