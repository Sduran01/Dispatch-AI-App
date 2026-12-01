// Friendly names for the generated API types. Regenerate schema.d.ts with
// `npm run gen:api` whenever the backend's request or response models change.
import type { components } from "./schema";

type Schemas = components["schemas"];

export type Me = Schemas["MeResponse"];
export type RegisterRequest = Schemas["RegisterRequest"];
export type RegisterResponse = Schemas["RegisterResponse"];
export type LoginRequest = Schemas["LoginRequest"];
export type ProfileUpdate = Schemas["ProfileUpdate"];
export type PasswordChange = Schemas["PasswordChange"];

export type JoinRequest = Schemas["JoinRequest"];
export type ApproveJoinResponse = Schemas["ApproveJoinResponse"];

export type Truck = Schemas["TruckResponse"];
export type TruckCreate = Schemas["TruckCreate"];
export type TruckUpdate = Schemas["TruckUpdate"];
export type EquipmentType = NonNullable<Truck["equipment_type"]>;

export type Driver = Schemas["DriverResponse"];
export type DriverCreate = Schemas["DriverCreate"];
export type DriverUpdate = Schemas["DriverUpdate"];

export type ActiveStatus = "active" | "inactive" | "all";

export type Load = Schemas["LoadResponse"];
export type LoadSummary = Schemas["LoadSummary"];
export type LoadPage = Schemas["LoadPage"];
export type LoadCreate = Schemas["LoadCreate"];
export type LoadUpdate = Schemas["LoadUpdate"];
export type LoadStatus = Load["status"];
export type StopIn = Schemas["StopIn"];
export type Stop = Schemas["StopOut"];
export type StopBrief = Schemas["StopBrief"];
export type BrokerIn = Schemas["BrokerIn"];

export type Document = Schemas["DocumentResponse"];
export type DocumentPage = Schemas["DocumentPage"];
export type DocumentRef = Schemas["DocumentRef"];
export type DocType = Document["doc_type"];
export type Extraction = Schemas["Extraction"];
export type ExtractionFlag = Schemas["ExtractionFlag"];
export type DocumentUpdate = Schemas["DocumentUpdate"];
export type LinkTarget = Schemas["LinkTarget"];
export type UploadResponse = Schemas["UploadResponse"];
export type UploadRequest = Schemas["UploadRequest"];

export type DocumentFilters = {
  load_id?: number;
  driver_id?: number;
  truck_id?: number;
  doc_type?: DocType;
  unlinked?: boolean;
  attached_to?: AttachedTo;
};

export type AttachedTo = "load" | "driver" | "truck" | "none";

export type SearchResults = Schemas["SearchResponse"];
export type LoadHit = Schemas["LoadHit"];
export type DriverHit = Schemas["DriverHit"];
export type TruckHit = Schemas["TruckHit"];
export type DocumentHit = Schemas["DocumentHit"];

export type LoadFilters = {
  status?: LoadStatus[];
  driver_id?: number;
  truck_id?: number;
  load_number?: string;
};

// Permission names checked by the UI. The backend enforces them; the UI only
// uses them to decide what to show (see docs/api-design.md §3).
export type Permission =
  | "organization.manage"
  | "members.manage"
  | "trucks.manage"
  | "drivers.manage"
  | "loads.view_all"
  | "loads.create"
  | "loads.update"
  | "loads.assign"
  | "loads.delete"
  | "documents.view_all"
  | "documents.upload"
  | "documents.manage";
