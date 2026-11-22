import { RGBA } from "@opentui/core";

export const red = RGBA.fromInts(255, 0, 0);
export const blue = RGBA.fromHex("#0000ff");
export const css = "rgb(1, 2, 3)";
export const options = { backgroundColor: "#fff" };

export function Frame() {
  return (
    <box borderColor="white">
      <box backgroundColor="#FFFFFF" title="hacopa" />
    </box>
  );
}
