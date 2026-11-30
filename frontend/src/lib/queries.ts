// Query keys and options shared by every screen, so mutations can invalidate
// exactly what they change.
import { queryOptions } from "@tanstack/react-query";

import * as api from "@/lib/api/endpoints";
import type { ActiveStatus } from "@/lib/api/types";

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
};
