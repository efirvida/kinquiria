/**
 * Which library a vocabulary method works on (ADR-0038). A library owns its vocabulary, so every
 * read and write names one. Absent, the project's destination library (the first writable library
 * on its path) is used, so a caller that predates library scope keeps working.
 */
import { MethodError } from "./errors.js";

export interface LibraryScope {
  readonly id: string;
  readonly root: string;
  readonly readOnly: boolean;
}

export interface LibraryScopes {
  /** The usable libraries of the project's path, in path order. */
  all(): readonly LibraryScope[];
  /** A library to read; absent: the destination library, else the first usable one. */
  read(libraryId?: string): LibraryScope;
  /** A library to write; absent: the destination library. A read-only one is `read_only_library`. */
  write(libraryId?: string): LibraryScope;
}

export function createLibraryScopes(all: () => readonly LibraryScope[]): LibraryScopes {
  const named = (libraryId: string): LibraryScope => {
    const found = all().find((scope) => scope.id === libraryId);
    if (found === undefined)
      throw new MethodError("not_found", `library ${libraryId} is not on the project's path`);
    return found;
  };
  const destination = (): LibraryScope | undefined => all().find((scope) => !scope.readOnly);
  return {
    all,
    read(libraryId) {
      if (libraryId !== undefined) return named(libraryId);
      const found = destination() ?? all()[0];
      if (found === undefined) throw new MethodError("not_found", "the project has no library");
      return found;
    },
    write(libraryId) {
      const scope = libraryId === undefined ? destination() : named(libraryId);
      if (scope === undefined)
        throw new MethodError("read_only_library", "every library of the project is read-only");
      if (scope.readOnly)
        throw new MethodError("read_only_library", `library ${scope.id} is read-only`);
      return scope;
    },
  };
}
