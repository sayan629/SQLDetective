import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../src/app/globals.css", import.meta.url),
  "utf8",
);

function luminance(hex) {
  const channels = hex.match(/[\da-f]{2}/gi).map((part) => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

test("admin primary button text contrasts with the accent background", () => {
  const foreground = css.match(
    /\.admin-actions \.button-primary\s*\{\s*color:\s*#([\da-f]{6})/i,
  )?.[1];
  const background = css.match(/--accent:\s*#([\da-f]{6})/i)?.[1];
  assert.ok(foreground && background, "Expected primary button color tokens");
  const values = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  assert.ok((values[0] + 0.05) / (values[1] + 0.05) >= 4.5);
});
