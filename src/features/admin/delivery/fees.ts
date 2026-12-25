import type { AdminArea } from "../core/areas";

/** The four numbers that make up a delivery promise. 0 for "free above" means never free. */
export type Terms = {
  fee: number | null;
  freeAbove: number | null;
  minOrder: number | null;
  eta: number | null;
};

export const termsOf = (row: {
  delivery_fee_paisa: number | null;
  free_delivery_above_paisa: number | null;
  min_order_paisa: number | null;
  eta_minutes: number | null;
}): Terms => ({
  fee: row.delivery_fee_paisa,
  freeAbove: row.free_delivery_above_paisa,
  minOrder: row.min_order_paisa,
  eta: row.eta_minutes,
});

/**
 * What applies in an area: its own number, else its city's, else the default. The same order as
 * private.delivery_terms() in the database, for showing where each number comes from.
 */
export function inherited(
  area: AdminArea,
  city: AdminArea | undefined,
  defaults: Terms,
): { terms: Terms; from: Terms } {
  const own = termsOf(area);
  const above = city ? termsOf(city) : { fee: null, freeAbove: null, minOrder: null, eta: null };
  const from: Terms = {
    fee: above.fee ?? defaults.fee,
    freeAbove: above.freeAbove ?? defaults.freeAbove,
    minOrder: above.minOrder ?? defaults.minOrder,
    eta: above.eta ?? defaults.eta,
  };
  return {
    from,
    terms: {
      fee: own.fee ?? from.fee,
      freeAbove: own.freeAbove ?? from.freeAbove,
      minOrder: own.minOrder ?? from.minOrder,
      eta: own.eta ?? from.eta,
    },
  };
}

/** What a customer pays for delivery on a bill of this size. */
export const feeFor = (subtotal: number, terms: Terms): number =>
  terms.freeAbove && subtotal >= terms.freeAbove ? 0 : (terms.fee ?? 0);
