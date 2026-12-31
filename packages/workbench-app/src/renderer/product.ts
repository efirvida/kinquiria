// The product name. This is the one place to change it; no other file may spell it, and user-visible
// text must never use the repository's working title.
export const PRODUCT_NAME = "Kinquiria";

/** Where the guides and the tutorials are; each place of the application has its own page there. */
export const WEB_SITE = "https://kinquiria.vercel.app";

/** The version of this application, from its package; the unit tests, which are not built, have none. */
export const PRODUCT_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "";
