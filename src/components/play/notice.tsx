import type { ReactNode } from "react";

import { Panel } from "@/components/kit/panel";

/** A full-width message for a state with no table: a bad link, a seat that is gone, a match that ended. */
export function Notice({ title, children, tone = "plain" }: { title: string; children?: ReactNode; tone?: "plain" | "warn" }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 py-10">
      <Panel role="alert" className={tone === "warn" ? "border-cc-orange" : undefined}>
        <h1 className="mb-2 text-[length:var(--cc-fs-h2)] font-bold leading-tight">{title}</h1>
        <div className="flex flex-col gap-3 text-[length:var(--cc-fs-body)]">{children}</div>
      </Panel>
    </main>
  );
}

/** "Back to ChainCraft": the launch's `return` address. It leaves the whole page (top window), since this client is often inside a frame. */
export function ReturnLink({ href, children = "Back to ChainCraft", onClick }: { href: string; children?: ReactNode; onClick?: () => void }) {
  return (
    <a
      href={href}
      target="_top"
      rel="noreferrer"
      onClick={onClick}
      className="inline-flex min-h-11 items-center justify-center self-start border-2 border-cc-primary bg-cc-primary px-4 font-bold text-cc-on-primary shadow-cc-sm hover:bg-cc-primary-hover"
    >
      {children}
    </a>
  );
}
