"use client";

// The latest error per seat, shown by Moves and never only inside
// Report. A two-seat table passes both seats so each line names its seat; a
// normal table passes its one seat and no name is added.

export function SeatErrors({ seats }: { seats: { seat?: string; errors: string[] | undefined }[] }) {
  const shown = seats.filter((s) => s.errors && s.errors.length > 0);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-testid="seat-errors">
      {shown.map((s, i) => (
        <p key={i} className="text-xs text-cc-warn-text">
          {s.seat ? `${s.seat}: ` : ""}
          {s.errors![s.errors!.length - 1]}
        </p>
      ))}
    </div>
  );
}
