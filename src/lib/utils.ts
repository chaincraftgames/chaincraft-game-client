import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDisplayName(identifier: string | undefined | null, preferred?: string | null): string {
  if (preferred && preferred.trim().length > 0) return preferred.trim();
  if (!identifier) return "";
  const id = identifier.toString();
  const isHexAddress = /^0x[a-fA-F0-9]{40}$/.test(id);
  if (isHexAddress) {
    return `${id.slice(0, 6)}…${id.slice(-4)}`;
  }
  return id;
}

export function formatNumber(num: number): string {
  if (num < 1000) return num.toString();
  if (num < 1000000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (num < 1000000000) return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  return `${(num / 1000000000).toFixed(1).replace(/\.0$/, '')}B`;
}
