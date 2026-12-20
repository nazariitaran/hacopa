export const PATH_SEPARATOR = "/";

export function parentPath(path: string): string {
  const index = path.lastIndexOf(PATH_SEPARATOR);
  return index === -1 ? "" : path.slice(0, index);
}

export function leafName(path: string): string {
  return path.slice(path.lastIndexOf(PATH_SEPARATOR) + 1);
}

export function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}${PATH_SEPARATOR}`);
}

export function pagePath(page: { readonly name: string; readonly folder: string | null }): string {
  return page.folder === null ? page.name : `${page.folder}${PATH_SEPARATOR}${page.name}`;
}
