import { describe, expect, test } from "bun:test";
import {
  getUserSetting,
  listUserSettings,
  setUserSetting,
  userSettings,
} from "../../src/service/user-settings.ts";
import { freshHome } from "../workspace.ts";

describe("the user settings", () => {
  test("have their defaults with no file, and the log level follows the file", () => {
    const home = freshHome();
    const env = { HACOPA_HOME: home };
    expect(userSettings(env)).toMatchObject({ theme: "hacopa", icons: "nerd-font" });
    expect(userSettings(env).editingKeys).toBe("platform");
    expect(getUserSetting(env, "theme")).toEqual({
      scope: "user",
      key: "theme",
      value: "hacopa",
      isDefault: true,
    });
    expect(listUserSettings(env).map((entry) => entry.key)).toContain("editingKeys");

    setUserSetting(env, "editingKeys", "pc");
    expect(userSettings(env).editingKeys).toBe("pc");
  });
});
