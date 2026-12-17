"use client";

// The Properties section: beside Moves, collapsed, never needed to make a move. It names the selected piece and the values
// this seat's own view gives for it; with Details on, the technical ones too. Read-only: nothing here sends anything.

import { FallbackPanel } from "./table-parts";
import type { PieceProperties } from "@/lib/play/properties";

export function PropertiesPanel({ props, details }: { props: PieceProperties | undefined; details: boolean }) {
  return (
    <FallbackPanel title="Properties" meta={props ? props.name : "Nothing selected"}>
      {!props ? (
        <p data-properties-empty className="text-sm text-cc-muted">
          Nothing is selected. Select a card or piece to see its values.
        </p>
      ) : (
        <div data-properties-for={props.name} className="flex flex-col gap-1 text-sm">
          <p className="font-semibold">{props.name}</p>
          {props.lines.length === 0 && props.technical.length === 0 ? (
            <p className="text-cc-muted">No values to show for this piece.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {props.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
              {details &&
                props.technical.map((line) => (
                  <li key={line} data-technical className="text-cc-muted">
                    {line}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
    </FallbackPanel>
  );
}
