/** How a provider's next page is addressed, shared by the connectors that page by number or offset. */

export interface Paging {
  /** Query parameter that moves forward. */
  readonly param: string;
  /** Query parameter that holds the page size. */
  readonly sizeParam: string;
  /** Value of `param` on the first request when the URL does not carry it. */
  readonly first: number;
  /** `offset`: the parameter advances by the page size; `page`: by one. */
  readonly kind: "offset" | "page";
}

/**
 * The URL of the next page, or undefined when this one was short (the results ran out). `count` is
 * how many records the page held.
 */
export function nextPageUrl(
  count: number | undefined,
  request: string,
  paging: Paging,
): string | undefined {
  const url = new URL(request);
  const size = Number(url.searchParams.get(paging.sizeParam));
  if (count === undefined || !Number.isFinite(size) || size < 1 || count < size) return undefined;
  const current = Number(url.searchParams.get(paging.param) ?? paging.first);
  url.searchParams.set(
    paging.param,
    String(paging.kind === "offset" ? current + size : current + 1),
  );
  return url.toString();
}
