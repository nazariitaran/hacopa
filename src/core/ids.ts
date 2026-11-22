declare const projectIdBrand: unique symbol;

/** A lower-case UUID version 7, as `Bun.randomUUIDv7()` makes. */
export type ProjectId = string & { readonly [projectIdBrand]: true };

export const PROJECT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isProjectId(id: string): id is ProjectId {
  return PROJECT_ID_PATTERN.test(id);
}
