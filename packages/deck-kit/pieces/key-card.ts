import { svgMarkup, valueOrThrow } from "../contract/brands.ts";
import type { SvgMarkup } from "../contract/brands.ts";
import type { KeyCard } from "../contract/recipes.ts";

const titleLimit = 9;
const detailLimit = 15;
const background = "#1f2933";

function fit(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function line(text: string, y: number, size: number, fill: string): string {
  return `<text x="72" y="${String(y)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${String(size)}" fill="${fill}">${escaped(text)}</text>`;
}

export function svgKeyImage(markup: string): SvgMarkup {
  return valueOrThrow(svgMarkup(markup));
}

export function textKeyCard(lines: {
  readonly title: string;
  readonly detail: string;
  readonly mark: "none" | "offline";
}): KeyCard {
  const markup = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`,
    `<rect width="144" height="144" fill="${background}"/>`,
    line(fit(lines.title, titleLimit), 62, 28, "#ffffff"),
    line(fit(lines.detail, detailLimit), 92, 16, "#cbd2d9"),
    lines.mark === "offline" ? line("Offline", 124, 16, "#f0b429") : "",
    `</svg>`,
  ].join("");
  return { image: svgKeyImage(markup) };
}
