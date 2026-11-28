/** Product identity. Integration docs fix the product name as CitySight; API/schema names stay BinSight. */
export const BRAND = "CitySight";
export const BRAND_MODULE = "Public bin planning";

/**
 * Optional local fixture origin (`npm run mock:api`). Must be unset on deployments.
 * When set, every page shows a "Local fixture API" banner so fixture responses can
 * never be mistaken for production data.
 */
export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/+$/, "");
export const USING_FIXTURE_API = API_BASE.length > 0;
export const apiUrl = (path: string) => API_BASE + path;

export const SESSION_KEY = "binsight.session.v1";
