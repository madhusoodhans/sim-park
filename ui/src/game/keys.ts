/** Key helpers. Keys you earn are yours for good (status "earned"); at sunset only conversations are forgotten. */
import type { J } from "../api";

export const SUNSET_RULE = "At sunset everyone on the island forgets you. Your keys and your notebook stay with you.";

export function earnedCount(g: J | null | undefined): number {
  const keys: J[] = Array.isArray(g?.keys) ? g!.keys : [];
  return keys.length ? keys.filter((k) => k.status === "earned").length : Number(g?.keys_earned ?? 0);
}
