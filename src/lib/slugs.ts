const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "login",
  "dashboard",
  "checkin",
  "auth",
  "webhook",
  "webhooks",
  "cron",
  "settings",
  "assets",
  "static",
  "_next",
  "app",
  "health",
]);

export function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

/**
 * Resolves a unique gym slug:
 * 1. Validates against reserved words.
 * 2. If `desiredSlug` is taken, appends `-${city}` (e.g., `iron-temple-bhopal`).
 * 3. If that's also taken, appends `-2`, `-3`, etc.
 */
export function resolveUniqueSlug(params: {
  desiredSlug: string;
  city: string;
  existingSlugs: Set<string>;
}): string {
  const base = sanitizeSlug(params.desiredSlug);
  if (!base || base.length < 3) {
    throw new Error("Slug must be at least 3 alphanumeric characters.");
  }
  if (isReservedSlug(base)) {
    throw new Error(`Slug "${base}" is a reserved system route.`);
  }

  if (!params.existingSlugs.has(base)) {
    return base;
  }

  const cityPart = sanitizeSlug(params.city);
  const cityCandidate = cityPart ? `${base}-${cityPart}`.slice(0, 60) : base;
  if (!isReservedSlug(cityCandidate) && !params.existingSlugs.has(cityCandidate)) {
    return cityCandidate;
  }

  let counter = 2;
  while (counter < 1000) {
    const numbered = `${cityCandidate}-${counter}`.slice(0, 64);
    if (!params.existingSlugs.has(numbered)) {
      return numbered;
    }
    counter += 1;
  }
  throw new Error("Unable to allocate unique slug");
}
