"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { moveJob, setDuty } from "./actions";
import {
  type OrderRider,
  orderRiderSchema,
  type RiderHome,
  riderHomeSchema,
  type RiderReason,
  type RiderResult,
  type RiderStep,
} from "./schemas";

const homeKey = ["rider-home"] as const;

/**
 * Riders read through functions, not tables, so there is nothing for Realtime to send: the
 * screen asks again, often while on duty and hardly otherwise. A new job also comes by push.
 */
export function useRiderHome(initial: RiderHome) {
  const query = useQuery({
    queryKey: homeKey,
    initialData: initial,
    staleTime: 5_000,
    refetchInterval: ({ state }) => (state.data?.on_duty ? 12_000 : 60_000),
    refetchOnWindowFocus: "always",
    queryFn: async (): Promise<RiderHome> => {
      const { data, error } = await getSupabaseBrowserClient().rpc("rider_home");
      if (error) throw new Error(error.message);
      return riderHomeSchema.parse(data);
    },
  });
  return { home: query.data, isError: query.isError };
}

/** Every answer of the server is the whole screen again, so a step shows at once. */
function useAnswer() {
  const client = useQueryClient();
  return (answer: RiderResult<RiderHome>) => {
    if (answer.ok) client.setQueryData(homeKey, answer.data);
    else void client.invalidateQueries({ queryKey: homeKey });
  };
}

export function useDuty() {
  return useMutation({
    mutationFn: ({ on, place }: { on: boolean; place: { lat: number; lng: number } | null }) =>
      setDuty(on, place),
    onSuccess: useAnswer(),
  });
}

export function useMoveJob() {
  return useMutation({
    mutationFn: (input: { job: string; step: RiderStep; reason: RiderReason | null }) =>
      moveJob(input),
    onSuccess: useAnswer(),
  });
}

export const orderRiderKey = (orderId: string) => ["order-rider", orderId] as const;

/** The rider of one order, for the dukan and the customer, while the order is on its way. */
export function useOrderRider(orderId: string, initial: OrderRider) {
  const { data } = useQuery({
    queryKey: orderRiderKey(orderId),
    initialData: initial,
    staleTime: 5_000,
    refetchInterval: ({ state }) => {
      const status = state.data?.status;
      return !status || status === "delivered" || status === "cancelled" ? false : 15_000;
    },
    queryFn: async (): Promise<OrderRider> => {
      const { data, error } = await getSupabaseBrowserClient().rpc("order_rider", {
        p_order_id: orderId,
      });
      if (error) throw new Error(error.message);
      return orderRiderSchema.parse(data);
    },
  });
  return data;
}
