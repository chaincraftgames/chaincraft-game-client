/** A game's id as words, for when no config names it: the revision tag and any date prefix are dropped ("go-fish--3eee388" becomes "Go fish"). */
export function plainGameName(id: string): string {
  const words = id.replace(/--[0-9a-f]{6,}$/i, "").replace(/^\d{8}-\d{4}-/, "").replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
}
