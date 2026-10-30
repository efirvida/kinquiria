import { piProviderCatalog } from "@kinquiria/driver/catalog";

/** Read once from Pi at load; the rest of the server receives it as data. */
export const defaultCatalog = piProviderCatalog();
