/**
 * Canonical identity helpers for cross-outlet menu products.
 *
 * A key is generated only when a MenuItem is first created without an explicit
 * key. Existing keys are immutable in the menu service so renames/category
 * edits cannot silently change coupon targeting.
 */
export const normalizeGlobalProductKey = (value: unknown): string | null => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error("Global product key must be a string");
  const key = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(key)) {
    throw new Error("Global product key must use 1-80 lowercase letters, numbers, dots, underscores or hyphens");
  }
  return key;
};

const slugPart = (value: string): string => value
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "");

/**
 * Deterministic initial key. Exact normalized name + category is intentional;
 * no fuzzy matching is used. Products with different labels/categories can be
 * deliberately linked by supplying the same key in Admin.
 */
export const buildInitialGlobalProductKey = (name: string, category: string): string => {
  const namePart = slugPart(name);
  const categoryPart = slugPart(category);
  if (!namePart || !categoryPart) {
    throw new Error("A global product key cannot be generated from this product name/category; provide an explicit shared key");
  }
  const key = `${namePart}__${categoryPart}`;
  if (key.length > 80) {
    throw new Error("The generated global product key exceeds 80 characters; provide a shorter explicit shared key");
  }
  return normalizeGlobalProductKey(key)!;
};
