/** Real pages written with the prototype, used as sample pages by the line checks and the bench page. */
const dir = import.meta.dir + "/pages/"
export const SAMPLES = [
  "Rich page syntax.md",
  "Rich page showcase.md",
  "Rollback plan.md",
  "Rich page demo.md",
  "Architecture.md",
  "Bubble sort.md",
  "poc-projecttui report.md",
].map((file) => dir + file)
export const name = (path: string): string => path.split("/").slice(-1)[0]!
