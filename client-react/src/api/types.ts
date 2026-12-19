export type ProfileType = "municipality" | "pbo" | "external" | "empty";
export interface Profile {
  id: number;
  name: string;
  url: string;
  type: ProfileType;
  status: "visible" | "hidden" | "pending" | "preview";
  sumMode: "complete" | "visible";
  parent: number | null;
  sectionId: number | null;
  pboCategoryId?: string | null;
  popupName?: string | null;
  ico?: string | null;
  databox?: string | null;
  edesky?: number | null;
  gpsX?: number | null;
  gpsY?: number | null;
  excludeInternalTransfers?: boolean;
  avatarType?: string | null;
  avatarUrl?: string | null;
}
export interface Year {
  year: number;
  hidden: boolean;
  validity?: string | null;
  status?: string | null;
  statusTime?: string | null;
  importUrl?: string | null;
  importFormat?: string | null;
  importPeriodMinutes?: number | null;
}
export interface User {
  id: number;
  login: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  lastLogin?: string | null;
  canInvite?: boolean;
  canRecover?: boolean;
  disabledAt?: string | null;
  managedProfiles?: { id: number; name: string }[];
  managedProfilesError?: string;
}
export interface ProfileManager {
  id: number;
  login: string;
  name?: string | null;
  email?: string | null;
  role: "profile-admin";
}
export interface Identity {
  id: number;
  login: string;
  name?: string;
  email?: string;
  roles: string[];
  managedProfiles: number[];

  mfaEnabled?: boolean;
}
export interface ImportJob {
  id: number;
  year: number;
  status: string;
  created: string;
  started?: string | null;
  finished?: string | null;
  validity?: string | null;
  error?: string | null;
  logs?: string | null;
  warningCount?: number | null;
}
export interface Option {
  id: number | string;
  name: string;
}

export interface SubprofilesSummary {
  year: number;
  total: number;
  budgetCount: number;
  withData: number;
  missingData: number;
}
