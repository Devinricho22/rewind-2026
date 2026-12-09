import { createHash, randomBytes } from "node:crypto";

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

export function newEditToken() {
  return randomBytes(24).toString("hex");
}

export function slugify(name) {
  const base = String(name || "my")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return base || "my";
}

export function slugSuffix() {
  return randomBytes(3).toString("hex"); // 6 hex chars
}
