/** What a line of a bill comes to, in paisa, or nothing while a number is missing. */
export function lineAmount(l: { cartons: number | null; pack_size: number | null; loose_pieces: number; rate_paisa: number | null; rate_per: "piece" | "carton"; discount_paisa: number }): number | null {
  if (l.rate_paisa == null || (l.cartons == null && !l.loose_pieces)) return null;
  const cartons = l.cartons ?? 0;
  // What single pieces cost when the rate is for a carton is not for us to guess.
  if (l.rate_per === "carton") return l.loose_pieces ? null : cartons * l.rate_paisa - l.discount_paisa;
  if (cartons && !l.pack_size) return null;
  return (cartons * (l.pack_size ?? 0) + l.loose_pieces) * l.rate_paisa - l.discount_paisa;
}
