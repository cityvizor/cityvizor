import { ProfileRecord, UserRecord } from "./database";

export interface UserToken {
  id: UserRecord["id"];
  login: string;
  name?: string;
  email?: string;
  roles: string[];
  managedProfiles: ProfileRecord["id"][];
  accessVersion?: number;
  tokenCode?: ProfileRecord["tokenCode"];
}
