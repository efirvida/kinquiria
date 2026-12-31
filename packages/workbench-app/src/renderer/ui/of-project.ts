const stores = new Set<{ clear(): void }>();

/**
 * What a view remembers by the path of a file while the application is open. The same path in another project is another file, so
 * all of it is forgotten when the project is left.
 */
export function ofProject<Store extends { clear(): void }>(store: Store): Store {
  stores.add(store);
  return store;
}

/** The project is left. */
export function forgetProject(): void {
  for (const store of stores) store.clear();
}
