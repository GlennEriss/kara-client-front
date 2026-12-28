/**
 * Un administrateur désactivé porte `isActive: false` sur sa fiche `admins`.
 * Il n'a plus accès à l'admin : ni session, ni pages, ni API.
 */
export function isDeactivatedAdmin(data: unknown): boolean {
  return !!data && typeof data === 'object' && (data as { isActive?: unknown }).isActive === false
}

/** Code renvoyé par la création de session pour un administrateur désactivé. */
export const ADMIN_ACCOUNT_DISABLED = 'ADMIN_ACCOUNT_DISABLED'
