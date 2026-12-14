// Copy and Share that never lie.
//
// navigator.clipboard and navigator.share exist only in a secure context
// (https, or http on localhost or 127.0.0.1). On a phone opening the client at
// a LAN address over plain http, neither exists. So a Copy button is shown
// only when the clipboard API is there, a Share button only when Web Share is
// there, and the text itself is always shown for selecting by hand. "Copied"
// is shown only after the clipboard write resolves.
//
// No imports: the tests pass fake navigators.

/** The parts of navigator these buttons use. */
export interface CopyNavigator {
  clipboard?: { writeText?: (text: string) => Promise<void> };
  share?: (data: ShareData) => Promise<void>;
}

export interface CopyCaps {
  canCopy: boolean;
  canShare: boolean;
}

export function copyCaps(nav: CopyNavigator | undefined): CopyCaps {
  return {
    canCopy: typeof nav?.clipboard?.writeText === "function",
    canShare: typeof nav?.share === "function",
  };
}

export type CopyStatus = "idle" | "copied" | "failed";

/** "copied" only once the write has resolved; "failed" on rejection or when there is no clipboard. */
export async function copyText(text: string, nav: CopyNavigator | undefined): Promise<CopyStatus> {
  if (!copyCaps(nav).canCopy) return "failed";
  try {
    await nav!.clipboard!.writeText!(text);
    return "copied";
  } catch {
    return "failed";
  }
}

export const COPY_FAILED = "Copy failed, select the text above";

export function copyLabel(status: CopyStatus, idle = "Copy"): string {
  return status === "copied" ? "Copied" : status === "failed" ? COPY_FAILED : idle;
}

/** "idle" after sharing or a cancel (nothing is shown); "failed" only for a real error. */
export type ShareStatus = "idle" | "failed";

export async function shareData(data: ShareData, nav: CopyNavigator | undefined): Promise<ShareStatus> {
  if (!copyCaps(nav).canShare) return "failed";
  try {
    await nav!.share!(data);
    return "idle";
  } catch (e) {
    return (e as { name?: unknown })?.name === "AbortError" ? "idle" : "failed";
  }
}
