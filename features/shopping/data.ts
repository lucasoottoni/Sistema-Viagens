import type { supabase } from "@/lib/supabase";
import type { SupabaseReadResult } from "@/lib/supabase-read-result";
import type { ShoppingItem, ShoppingSource } from "@/lib/shopping";
import { normalizeTripIds } from "../../lib/trip-data-scope.ts";

type SupabaseClient = typeof supabase;

export type ShoppingImageRow = {
  id: string;
  item_id: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  is_primary: boolean;
  position: number;
};

export type ShoppingSourceRow = {
  id: string;
  item_id: string;
  source_type: ShoppingSource["sourceType"];
  is_preferred: boolean;
  store_name: string | null;
  product_url: string | null;
  city_name: string | null;
  address: string | null;
  map_url: string | null;
  opening_hours: string | null;
  observed_price_cents: number | null;
  currency: string;
  availability: string | null;
  visit_on: string | null;
  delivery_destination: string | null;
  accepts_packages_confirmed: boolean | null;
  acceptance_from: string | null;
  deliver_by: string | null;
  estimated_delivery_days: number | null;
  buffer_days: number;
  purchase_by: string | null;
  reminder_on: string | null;
  tracking_code: string | null;
  tracking_url: string | null;
  notes: string | null;
};

export type ShoppingItemRow = {
  id: string;
  list_id: string;
  title: string;
  description: string | null;
  category: string;
  status: ShoppingItem["status"];
  priority: ShoppingItem["priority"];
  quantity: number;
  brand: string | null;
  model: string | null;
  size: string | null;
  color: string | null;
  sku: string | null;
  recipient: string | null;
  target_price_cents: number | null;
  actual_price_cents: number | null;
  currency: string;
  practical_notes: string | null;
  purchased_at: string | null;
  position: number;
  updated_at: string;
  shopping_item_sources: ShoppingSourceRow[];
  shopping_item_images: ShoppingImageRow[];
};

export type ShoppingListRow = {
  id: string;
  trip_id: string;
  title: string;
  notes: string | null;
  position: number;
  shopping_items: ShoppingItemRow[];
};

export async function fetchShoppingLists(
  client: SupabaseClient,
  tripIds: (string | null | undefined)[] | null,
  signal?: AbortSignal,
): Promise<SupabaseReadResult<ShoppingListRow>> {
  const normalizedTripIds = normalizeTripIds(tripIds);
  let query = client
    .from("shopping_lists")
    .select("id,trip_id,title,notes,position,shopping_items(id,list_id,title,description,category,status,priority,quantity,brand,model,size,color,sku,recipient,target_price_cents,actual_price_cents,currency,practical_notes,purchased_at,position,updated_at,shopping_item_sources(id,item_id,source_type,is_preferred,store_name,product_url,city_name,address,map_url,opening_hours,observed_price_cents,currency,availability,visit_on,delivery_destination,accepts_packages_confirmed,acceptance_from,deliver_by,estimated_delivery_days,buffer_days,purchase_by,reminder_on,tracking_code,tracking_url,notes),shopping_item_images(id,item_id,storage_path,file_name,content_type,size_bytes,width,height,is_primary,position))");
  if (normalizedTripIds?.length) query = query.in("trip_id", normalizedTripIds);
  const abortableQuery = signal ? query.abortSignal(signal) : query;
  let result = await abortableQuery.order("position", { ascending: true });

  if (result.data && normalizedTripIds?.length) {
    const allowed = new Set(normalizedTripIds);
    const hasRogueLists = (result.data as ShoppingListRow[]).some((list) => !allowed.has(list.trip_id));
    if (hasRogueLists) {
      result = {
        ...result,
        data: (result.data as ShoppingListRow[]).filter((list) => allowed.has(list.trip_id)),
      };
    }
  }

  // The joined select is a string so the Supabase client cannot infer nested
  // row types. Keep the single assertion at this feature's data boundary.
  return result as unknown as SupabaseReadResult<ShoppingListRow>;
}

export async function createShoppingImageUrlMap(
  client: SupabaseClient,
  images: Array<{ id: string; storage_path: string }>,
  signal?: AbortSignal,
) {
  const signedImageUrls = new Map<string, string>();
  if (!images?.length || signal?.aborted) return signedImageUrls;

  const pendingUrls = Promise.all(images.map(async (image) => {
    if (signal?.aborted) return;
    try {
      const { data } = await client.storage
        .from("shopping-images")
        .createSignedUrl(image.storage_path, 3600);
      if (!signal?.aborted && data?.signedUrl) signedImageUrls.set(image.id, data.signedUrl);
    } catch {
      // Ignore individual signing failure or abort
    }
  }));

  if (!signal) {
    await pendingUrls;
    return signedImageUrls;
  }
  if (signal.aborted) return signedImageUrls;

  let resolveAborted!: () => void;
  const onAbort = () => resolveAborted();
  const aborted = new Promise<void>((resolve) => {
    resolveAborted = resolve;
    signal.addEventListener("abort", onAbort, { once: true });
  });
  if (signal.aborted) onAbort();

  try {
    await Promise.race([pendingUrls, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
  return signedImageUrls;
}
