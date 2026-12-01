import { request } from "./client";
import type {
  ActiveStatus,
  ApproveJoinResponse,
  Driver,
  DriverCreate,
  DriverUpdate,
  Document,
  DocumentFilters,
  DocumentPage,
  DocType,
  DocumentUpdate,
  JoinRequest,
  LinkTarget,
  Load,
  LoadCreate,
  LoadFilters,
  LoadPage,
  LoadStatus,
  LoadUpdate,
  LoginRequest,
  Me,
  PasswordChange,
  ProfileUpdate,
  RegisterRequest,
  RegisterResponse,
  SearchResults,
  Truck,
  TruckCreate,
  TruckUpdate,
  UploadRequest,
  UploadResponse,
} from "./types";

export const auth = {
  me: () => request<Me>("/api/auth/me"),
  login: (body: LoginRequest) => request<Me>("/api/auth/login", { method: "POST", body }),
  register: (body: RegisterRequest) =>
    request<RegisterResponse>("/api/auth/register", { method: "POST", body }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  logoutAll: () => request<void>("/api/auth/logout-all", { method: "POST" }),
  updateMe: (body: ProfileUpdate) => request<Me>("/api/auth/me", { method: "PATCH", body }),
  changePassword: (body: PasswordChange) =>
    request<void>("/api/auth/password", { method: "POST", body }),
};

export const organization = {
  joinCode: () => request<{ join_code: string }>("/api/organization/join-code"),
  regenerateJoinCode: () =>
    request<{ join_code: string }>("/api/organization/join-code/regenerate", { method: "POST" }),
  joinRequests: () => request<JoinRequest[]>("/api/organization/join-requests"),
  approve: (userId: number, driverId: number | null) =>
    request<ApproveJoinResponse>(`/api/organization/join-requests/${userId}/approve`, {
      method: "POST",
      body: driverId === null ? undefined : { driver_id: driverId },
    }),
  reject: (userId: number) =>
    request<void>(`/api/organization/join-requests/${userId}/reject`, { method: "POST" }),
};

export const trucks = {
  list: (status: ActiveStatus) => request<Truck[]>("/api/trucks", { query: { status } }),
  create: (body: TruckCreate) => request<Truck>("/api/trucks", { method: "POST", body }),
  update: (id: number, body: TruckUpdate) =>
    request<Truck>(`/api/trucks/${id}`, { method: "PATCH", body }),
  deactivate: (id: number) => request<Truck>(`/api/trucks/${id}/deactivate`, { method: "POST" }),
  reactivate: (id: number) => request<Truck>(`/api/trucks/${id}/reactivate`, { method: "POST" }),
};

export const drivers = {
  me: () => request<Driver>("/api/drivers/me"),
  list: (status: ActiveStatus) => request<Driver[]>("/api/drivers", { query: { status } }),
  create: (body: DriverCreate) => request<Driver>("/api/drivers", { method: "POST", body }),
  update: (id: number, body: DriverUpdate) =>
    request<Driver>(`/api/drivers/${id}`, { method: "PATCH", body }),
  deactivate: (id: number) => request<Driver>(`/api/drivers/${id}/deactivate`, { method: "POST" }),
  reactivate: (id: number) => request<Driver>(`/api/drivers/${id}/reactivate`, { method: "POST" }),
};

export const loads = {
  list: (filters: LoadFilters, page: { limit: number; offset: number }) =>
    request<LoadPage>("/api/loads", {
      query: {
        status: filters.status,
        driver_id: filters.driver_id?.toString(),
        truck_id: filters.truck_id?.toString(),
        load_number: filters.load_number,
        limit: String(page.limit),
        offset: String(page.offset),
      },
    }),
  get: (id: number) => request<Load>(`/api/loads/${id}`),
  create: (body: LoadCreate) => request<Load>("/api/loads", { method: "POST", body }),
  update: (id: number, body: LoadUpdate) =>
    request<Load>(`/api/loads/${id}`, { method: "PATCH", body }),
  /** The assigned driver's own notes (only that driver may write them). */
  setDriverNotes: (id: number, driverNotes: string | null) =>
    request<Load>(`/api/loads/${id}/driver-notes`, { method: "PATCH", body: { driver_notes: driverNotes } }),
  setStatus: (id: number, status: LoadStatus) =>
    request<Load>(`/api/loads/${id}/status`, { method: "POST", body: { status } }),
  remove: (id: number) => request<void>(`/api/loads/${id}`, { method: "DELETE" }),
};

export const documents = {
  startUpload: (body: UploadRequest) =>
    request<UploadResponse>("/api/documents/uploads", { method: "POST", body }),
  finalize: (body: { upload_token: string; doc_type: DocType; title?: string | null; links?: LinkTarget[] }) =>
    request<Document>("/api/documents", { method: "POST", body }),
  list: (filters: DocumentFilters, page = { limit: 100, offset: 0 }) =>
    request<DocumentPage>("/api/documents", {
      query: {
        load_id: filters.load_id?.toString(),
        driver_id: filters.driver_id?.toString(),
        truck_id: filters.truck_id?.toString(),
        doc_type: filters.doc_type,
        unlinked: filters.unlinked ? "true" : undefined,
        attached_to: filters.attached_to,
        limit: String(page.limit),
        offset: String(page.offset),
      },
    }),
  get: (id: number) => request<Document>(`/api/documents/${id}`),
  /** Same-origin URL that redirects to a short-lived storage link (use in href/src). */
  fileUrl: (id: number) => `/api/documents/${id}/file`,
  update: (id: number, body: DocumentUpdate) =>
    request<Document>(`/api/documents/${id}`, { method: "PATCH", body }),
  addLink: (id: number, target: LinkTarget) =>
    request<Document>(`/api/documents/${id}/links`, { method: "POST", body: target }),
  removeLink: (id: number, linkId: number) =>
    request<Document>(`/api/documents/${id}/links/${linkId}`, { method: "DELETE" }),
  remove: (id: number) => request<void>(`/api/documents/${id}`, { method: "DELETE" }),
  /** Start reading a rate confirmation in the background (poll `get` for the result). */
  extract: (id: number) => request<Document>(`/api/documents/${id}/extract`, { method: "POST" }),
};

export const search = {
  query: (q: string, limit: number) =>
    request<SearchResults>("/api/search", { query: { q, limit: limit.toString() } }),
};
