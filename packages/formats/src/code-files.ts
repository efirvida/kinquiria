/** The files that a person writes to compute something, by the end of their name: the only list of them. */
export const CODE_FILES: ReadonlySet<string> = new Set(
  ".py .ipynb .r .rmd .jl .m .sh .bat .ps1 .c .h .cpp .hpp .f .f90 .f95 .js .ts .java .sql .stan .do .sas .inp .geo .lean".split(
    " ",
  ),
);
export const isCodeFile = (path: string): boolean =>
  CODE_FILES.has(/\.[^./\\]+$/.exec(path)?.[0].toLowerCase() ?? "");
