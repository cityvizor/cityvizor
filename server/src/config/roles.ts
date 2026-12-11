function isManagedProfile(req): boolean {
  const user = req.user;
  const profileId = Number(req.params.profile);
  return userManagesProfile(user, profileId);
}

export function userManagesProfile(user, profileId: number): boolean {
  // we need logged user
  if (!user) return false;

  // we need profile id
  if (!profileId) return false;

  if (!user.managedProfiles || user.managedProfiles.length === 0) return false;

  return user.managedProfiles.indexOf(profileId) !== -1;
}

export const aclRoles = {
  guest: {
    can: {
      "login:login": true,
    },
  },

  user: {
    can: {
      "login:renew": true,
    },
  },

  admin: {
    can: {
      "admin-monitoring:read": true,
      "profiles:list": true,
      "profiles:read": true,
      "profiles:write": true,
      "profile-years:list": true,
      "profile-years:read": true,
      "profile-years:write": true,
      "profile-imports:list": true,
      "profile-managers:list": true,
      "profile-accounting:list": true,
      "profile-accounting:write": true,
      "users:manage": true,
      "options:read": true,
      "options:write": true,
    },
  },

  importer: {
    can: {
      "profile-accounting:write": req => isManagedProfile(req),
    },
  },

  "profile-admin": {
    can: {
      "account:manage-self": true,
      "profiles:list": true,
      "profiles:read": req => isManagedProfile(req),
      "profiles:write": req => isManagedProfile(req),
      "profile-years:list": req => isManagedProfile(req),
      "profile-years:read": req => isManagedProfile(req),
      "profile-years:write": req => isManagedProfile(req),
      "profile-imports:list": req => isManagedProfile(req),
      "profile-managers:list": req => isManagedProfile(req),
      "profile-accounting:list": req => isManagedProfile(req),
      "profile-accounting:write": req => isManagedProfile(req),
      "options:read": true,
      "options:write": false,
    },
  },
};
