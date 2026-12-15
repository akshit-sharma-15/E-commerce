export const PERMISSIONS = {
  VIEW_INVENTORY: 'VIEW_INVENTORY',
  VIEW_SALES: 'VIEW_SALES',
  CREATE_PRODUCT: 'CREATE_PRODUCT',
  UPDATE_PRODUCT: 'UPDATE_PRODUCT',
  DELETE_PRODUCT: 'DELETE_PRODUCT',
  BULK_UPLOAD: 'BULK_UPLOAD',
  EXPORT_DATA: 'EXPORT_DATA',
  AI_READ: 'AI_READ',
  AI_WRITE: 'AI_WRITE',
  AI_DELETE: 'AI_DELETE',
  MANAGE_AGENT_KEYS: 'MANAGE_AGENT_KEYS',
};

const ROLE_PERMISSIONS = {
  ADMIN: new Set(Object.values(PERMISSIONS)),
  MANAGER: new Set([
    PERMISSIONS.VIEW_INVENTORY,
    PERMISSIONS.VIEW_SALES,
    PERMISSIONS.CREATE_PRODUCT,
    PERMISSIONS.UPDATE_PRODUCT,
    PERMISSIONS.BULK_UPLOAD,
    PERMISSIONS.EXPORT_DATA,
    PERMISSIONS.AI_READ,
    PERMISSIONS.AI_WRITE,
  ]),
  ANALYST: new Set([
    PERMISSIONS.VIEW_INVENTORY,
    PERMISSIONS.VIEW_SALES,
    PERMISSIONS.EXPORT_DATA,
    PERMISSIONS.AI_READ,
  ]),
};

export function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role];
  return perms ? perms.has(permission) : false;
}

export function getPermissionsForRole(role) {
  const perms = ROLE_PERMISSIONS[role];
  return perms ? Array.from(perms) : [];
}

export const AI_TOOL_PERMISSION = {
  update_product_stock: PERMISSIONS.AI_WRITE,
  create_product: PERMISSIONS.AI_WRITE,
  delete_product: PERMISSIONS.AI_DELETE,
  trigger_export: PERMISSIONS.EXPORT_DATA,
  open_upload_modal: PERMISSIONS.BULK_UPLOAD,
  render_dashboard: PERMISSIONS.AI_READ,
};
