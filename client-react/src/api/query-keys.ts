export const keys = {
  profiles: ["profiles"] as const,
  subprofilesSummary: (id: number) => ["subprofiles-summary", id] as const,
  profile: (id: number) => ["profile", id] as const,
  years: (id: number) => ["years", id] as const,
  imports: (id: number) => ["imports", id] as const,
  profileManagers: (id: number) => ["profile-managers", id] as const,
  users: ["users"] as const,
  user: (id: number) => ["user", id] as const,
  invitation: (id: number) => ["account-invitation", id] as const,
  assignments: (id: number) => ["assignments", id] as const,
  options: (name: string) => ["options", name] as const,
};
