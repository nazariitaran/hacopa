import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import { ICONS, type Icons } from "../core/icons.ts";
import { USER_SETTING_DEFAULTS } from "../core/settings.ts";
import { appliedTheme } from "../core/themes/names.ts";
import type { Theme, ThemeColours } from "../core/themes/tokens.ts";
import { userSettings } from "../service/user-settings.ts";
import type { AppStore } from "./state/app-state.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** The theme and icons the frame is drawn with. */
export interface Look {
  readonly theme: Theme;
  readonly icons: Icons;
}

/**
 * The look of the first frame: the user's theme and icons. A settings file that does not read gives
 * the defaults; the app state shows its error once it opens.
 */
export function startLook(env: Env): Look {
  let settings = USER_SETTING_DEFAULTS;
  try {
    settings = userSettings(env);
  } catch {}
  return { theme: appliedTheme(undefined, settings.theme).theme, icons: ICONS[settings.icons] };
}

/** The renderer options a look sets, so the cells no box covers have the theme's background. */
export function rendererColours(look: Look): { backgroundColor: string } {
  return { backgroundColor: look.theme.colours.background };
}

export interface LookStore {
  get(): Look;
  subscribe(listener: () => void): () => void;
  /** From now on the look is the app state's. Returns the function that stops it. */
  follow(app: AppStore): () => void;
}

/**
 * Holds the look from the first frame on. The renderer paints its own background once at creation,
 * so a theme switch also hands it the new background.
 */
export function createLookStore(
  initial: Look,
  renderer: { setBackgroundColor(colour: string): void },
): LookStore {
  let look = initial;
  const listeners = new Set<() => void>();

  function update(next: Look): void {
    if (next.theme === look.theme && next.icons === look.icons) return;
    if (next.theme !== look.theme) renderer.setBackgroundColor(next.theme.colours.background);
    look = next;
    for (const listener of [...listeners]) listener();
  }

  return {
    get: () => look,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    follow(app) {
      const take = () => {
        const { theme, icons } = app.getState();
        update({ theme, icons });
      };
      take();
      return app.subscribe(take);
    },
  };
}

const LookContext = createContext<Look | null>(null);

export function LookProvider({ store, children }: { store: LookStore; children?: ReactNode }) {
  const look = useSyncExternalStore(store.subscribe, store.get);
  return <LookContext value={look}>{children}</LookContext>;
}

function useLook(): Look {
  const look = useContext(LookContext);
  if (look === null) throw new Error("a themed component is drawn outside LookProvider");
  return look;
}

export function useColours(): ThemeColours {
  return useLook().theme.colours;
}

export function useIcons(): Icons {
  return useLook().icons;
}
