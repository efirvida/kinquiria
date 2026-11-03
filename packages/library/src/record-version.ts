/**
 * The version every library record carries. It lives apart from `records.ts`, which validates with the ledger and the core
 * (and so with Node's file system), so a browser bundle that only needs the constant (keywords.ts) does not take them along.
 */
export const LIBRARY_RECORD_VERSION = "library-record.v1";
