import { describe } from "bun:test";
import type { ProjectRecord } from "../../../src/core/entities/project.ts";
import type { Store } from "../../../src/store/store.ts";
import { archiveContract } from "./archive.ts";
import { commentContract } from "./comments.ts";
import { dependencyContract } from "./dependencies.ts";
import { folderContract } from "./folders.ts";
import { inboxContract } from "./inbox.ts";
import { milestoneContract } from "./milestones.ts";
import { pageContract } from "./pages.ts";
import { planContract } from "./plans.ts";
import { projectContract } from "./project.ts";
import { rankContract } from "./rank.ts";
import { searchContract } from "./search.ts";
import { settingsContract } from "./settings.ts";
import { statusContract } from "./statuses.ts";
import { tagContract } from "./tags.ts";
import { ticketContract } from "./tickets.ts";

/** How the contract suite gets stores from a provider. */
export interface StoreFactory {
  /** Creates a new project and returns its store. */
  create(project: ProjectRecord): Promise<Store>;
  /** Opens an existing project's store again, as another process would. */
  open(id: string): Promise<Store>;
}

/** The cases every `Store` provider passes. Each group of methods adds its file here. */
export function runStoreContract(provider: string, factory: StoreFactory): void {
  describe(`${provider} store contract`, () => {
    projectContract(factory);
    statusContract(factory);
    settingsContract(factory);
    ticketContract(factory);
    tagContract(factory);
    milestoneContract(factory);
    planContract(factory);
    dependencyContract(factory);
    rankContract(factory);
    folderContract(factory);
    pageContract(factory);
    commentContract(factory);
    archiveContract(factory);
    inboxContract(factory);
    searchContract(factory);
  });
}
