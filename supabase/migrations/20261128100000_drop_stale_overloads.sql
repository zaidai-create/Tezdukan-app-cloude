-- Overloads that later migrations replaced, kept by a project where the drops were skipped. A
-- call that leaves out optional arguments then matches two functions and fails ("function ...
-- is not unique"): it broke the dukan page on the hosted project. There they were renamed out
-- of the way by hand on 2026-11-28; this removes them wherever they remain, under either name.
drop function if exists public.storefront_products(uuid, text, uuid, integer, numeric, numeric);
drop function if exists public.storefront_products_retired_6arg(uuid, text, uuid, integer, numeric, numeric);
drop function if exists public.my_buy_again(integer);
drop function if exists public.my_buy_again_retired_1arg(integer);
drop function if exists public.place_customer_order(uuid, jsonb, text, text, uuid);
drop function if exists public.place_customer_order_retired_text_address(uuid, jsonb, text, text, uuid);
