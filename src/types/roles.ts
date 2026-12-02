export const USER_ROLES = [
  'system_admin',
  'org_admin',
  'tax_manager',
  'tax_analyst',
  'external_auditor',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['active', 'invited', 'suspended'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/**
 * Roles allowed to manage users and read the audit log.
 * `system_admin` is granted every org-level permission by convention.
 */
export const ADMIN_ROLES: readonly UserRole[] = ['system_admin', 'org_admin'];

/** Roles that lead cases (create/edit); used by future vault modules. */
export const CASE_LEAD_ROLES: readonly UserRole[] = [
  'system_admin',
  'org_admin',
  'tax_manager',
];

/** Roles that can upload and tag documents. */
export const UPLOADER_ROLES: readonly UserRole[] = [
  'system_admin',
  'org_admin',
  'tax_manager',
  'tax_analyst',
];
