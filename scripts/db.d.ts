declare module "*.db" {
  /** Imported `with { type: "file" }`: the file's path, inside a compiled binary too. */
  const path: string;
  export default path;
}
