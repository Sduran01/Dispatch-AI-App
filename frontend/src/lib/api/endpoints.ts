import { request } from "./client";
import type {
  ActiveStatus,
  ApproveJoinResponse,
  Driver,
  DriverCreate,
  DriverUpdate,
  JoinRequest,
  LoginRequest,
  Me,
  RegisterRequest,
  RegisterResponse,
  Truck,
  TruckCreate,
  TruckUpdate,
} from "./types";

export const auth = {
  me: () => request<Me>("/api/auth/me"),
  login: (body: LoginRequest) => request<Me>("/api/auth/login", { method: "POST", body }),
  register: (body: RegisterRequest) =>
    request<RegisterResponse>("/api/auth/register", { method: "POST", body }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),
  logoutAll: () => request<void>("/api/auth/logout-all", { method: "POST" }),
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
