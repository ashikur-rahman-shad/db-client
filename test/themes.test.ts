import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "@/lib/themes";

const css = fs.readFileSync("src/app/globals.css", "utf8");
const colors = (theme: string) => Object.fromEntries([...css.split(`[data-theme="${theme}"] {`)[1].split("}")[0].matchAll(/--([\w-]+): (#\w{6})/g)].map((m) => [m[1], m[2]]));
const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

describe.each(Object.keys(THEMES).filter((t) => t !== "system"))("theme %s", (name) => {
  const c = colors(name);
  it("defines every colour", () => expect(Object.keys(c).sort()).toEqual(Object.keys(colors("light")).sort()));
  it("is readable", () => {
    const weak = (texts: string[], backs: string[], min: number) => texts.flatMap((t) => backs.filter((b) => contrast(c[t], c[b]) < min).map((b) => `${t} on ${b}: ${contrast(c[t], c[b]).toFixed(2)}`));
    expect([
      ...weak(["ink"], ["bg", "panel", "raised", "hover", "strip", "accent-soft", "old", "new", "gone", "new-strong"], 4.5),
      ...weak(["soft"], ["bg", "panel", "raised", "hover", "strip", "accent-soft"], 4.5),
      ...weak(["accent", "danger"], ["bg", "panel", "raised"], 4.5), ...weak(["accent-ink"], ["accent"], 4.5), ...weak(["faint"], ["bg", "panel", "raised"], 3),
    ]).toEqual([]);
  });
});
