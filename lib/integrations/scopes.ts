/** Client-safe constants; do not import the database into client components. */
export const SERVICE_SCOPES = ["campaigns:read", "campaigns:write", "instagram:read", "operations:read", "social:read", "social:write", "social:activate"] as const;
