import type { ShoppingItem, ShoppingItemDraft, ShoppingSource } from "../../lib/shopping.ts";
import { coerceShoppingCurrency, compressShoppingImage } from "../../lib/shopping.ts";
import type { supabase } from "../../lib/supabase.ts";

type SupabaseClient = typeof supabase;
type ImageProcessor = typeof compressShoppingImage;

export async function createShoppingList(
  client: SupabaseClient,
  tripId: string,
  userId: string,
  title: string,
  notes: string,
) {
  const normalizedTitle = title.trim();
  if (normalizedTitle.length < 2) throw new Error("Informe um nome com pelo menos 2 caracteres.");
  const { data, error } = await client
    .from("shopping_lists")
    .insert({
      trip_id: tripId,
      created_by: userId,
      title: normalizedTitle,
      notes: notes.trim() || null,
    })
    .select("id")
    .single();
  if (error) throw error;
  if (!data?.id) throw new Error("A lista não foi criada. Atualize a tela e tente novamente.");
  return data.id as string;
}

export function shoppingSourcePayload(source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">) {
  return {
    source_type: source.sourceType,
    is_preferred: source.isPreferred,
    store_name: source.storeName || null,
    product_url: source.productUrl || null,
    city_name: source.cityName || null,
    address: source.address || null,
    map_url: source.mapUrl || null,
    opening_hours: source.openingHours || null,
    observed_price_cents: source.observedPriceCents,
    currency: coerceShoppingCurrency(source.currency),
    availability: source.availability || null,
    visit_on: source.visitOn || null,
    delivery_destination: source.deliveryDestination || null,
    accepts_packages_confirmed: source.acceptsPackagesConfirmed,
    acceptance_from: source.acceptanceFrom || null,
    deliver_by: source.deliverBy || null,
    estimated_delivery_days: source.estimatedDeliveryDays,
    buffer_days: source.bufferDays,
    reminder_on: source.reminderOn || null,
    tracking_code: source.trackingCode || null,
    tracking_url: source.trackingUrl || null,
    notes: source.notes || null,
  };
}

export async function saveShoppingSource(
  client: SupabaseClient,
  itemId: string,
  source: Omit<ShoppingSource, "id" | "itemId" | "purchaseBy">,
  editingSource?: ShoppingSource,
) {
  const { data, error } = await client.rpc("save_shopping_item_source", {
    p_item_id: itemId,
    p_source_id: editingSource?.id || null,
    p_source_payload: shoppingSourcePayload(source),
  });
  if (error) throw error;
  if (!data?.id) throw new Error("A opção de compra não foi salva. Atualize a tela e tente novamente.");
  return data.id as string;
}

export async function markShoppingItemPurchased(
  client: SupabaseClient,
  itemId: string,
  expectedUpdatedAt: string,
  purchasedAt = new Date().toISOString(),
) {
  const { data, error } = await client
    .from("shopping_items")
    .update({ status: "purchased", purchased_at: purchasedAt })
    .eq("id", itemId)
    .eq("updated_at", expectedUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Este item foi alterado em outra janela. Atualize a lista antes de concluir a compra.");
  return data.id as string;
}

export async function deleteShoppingSource(client: SupabaseClient, sourceId: string) {
  const { data, error } = await client
    .from("shopping_item_sources")
    .delete()
    .eq("id", sourceId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Esta opção de compra não existe mais. Atualize a lista antes de tentar novamente.");
}

function storageErrorStatus(error: unknown) {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as { status?: unknown; originalError?: unknown };
  if (typeof candidate.status === "number") return candidate.status;
  if (candidate.originalError && typeof candidate.originalError === "object") {
    const status = (candidate.originalError as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

/**
 * Storage can return a successful empty array when RLS silently filters a
 * delete. Verify every omitted path before deleting its metadata; a 400/404
 * from `exists` is the SDK's explicit "not found" result.
 */
async function removeShoppingImagePaths(client: SupabaseClient, paths: string[]) {
  try {
    const storage = client.storage.from("shopping-images");
    const removal = await storage.remove(paths);
    if (removal.error || !Array.isArray(removal.data)) return false;

    const removedPaths = new Set(removal.data.map((file) => file.name).filter((path) => typeof path === "string"));
    for (const path of paths) {
      if (removedPaths.has(path)) continue;
      const exists = await storage.exists(path);
      if (exists.data === true) return false;
      if (exists.data === false && !exists.error) continue;
      if (exists.data === false && [400, 404].includes(storageErrorStatus(exists.error) || 0)) continue;
      return false;
    }
    return true;
  } catch {
    // An unknown cleanup result is not success: preserve metadata and the item
    // so the user can retry instead of orphaning a possibly stored object.
    return false;
  }
}

export async function saveShoppingItem(
  client: SupabaseClient,
  userId: string,
  tripId: string,
  draft: ShoppingItemDraft,
  editingItem?: ShoppingItem,
  imageProcessor: ImageProcessor = compressShoppingImage,
) {
  const purchasedAt = draft.status === "purchased"
    ? editingItem?.purchasedAt || new Date().toISOString()
    : null;
  const itemPayload = {
    list_id: draft.listId,
    title: draft.title,
    description: draft.description || null,
    category: draft.category,
    status: draft.status,
    priority: draft.priority,
    quantity: draft.quantity,
    brand: draft.brand || null,
    model: draft.model || null,
    size: draft.size || null,
    color: draft.color || null,
    sku: draft.sku || null,
    recipient: draft.recipient || null,
    target_price_cents: draft.targetPriceCents,
    actual_price_cents: draft.actualPriceCents,
    currency: coerceShoppingCurrency(draft.currency),
    practical_notes: draft.practicalNotes || null,
    purchased_at: purchasedAt,
  };

  const existingImageCount = editingItem?.images.length || 0;
  if (existingImageCount + draft.imageFiles.length > 5) {
    throw new Error(`Este item já tem ${existingImageCount} imagem(ns). O limite total é 5.`);
  }

  // Decode and compress every image before changing persisted item fields. A
  // malformed or oversized source therefore cannot leave a partially saved edit.
  const processedImages = [];
  for (const imageFile of draft.imageFiles) {
    processedImages.push(await imageProcessor(imageFile, draft.legibilityMode));
  }

  let itemId = editingItem?.id || "";
  let createdItem = false;
  // Track every upload attempt before awaiting Storage. The request can time
  // out after the object was stored, so a rejected/error response is ambiguous.
  const possiblyUploadedPaths: string[] = [];
  const insertedImageIds: string[] = [];
  try {
    if (!editingItem) {
      const creation = await client
        .from("shopping_items")
        .insert({ ...itemPayload, created_by: userId })
        .select("id")
        .single();
      if (creation.error) throw creation.error;
      itemId = creation.data.id;
      createdItem = true;
    }

    // A new item may include its first purchase option. Existing options are
    // edited independently and are never overwritten here.
    if (!editingItem && draft.source) {
      const sourcePayload = { item_id: itemId, ...shoppingSourcePayload(draft.source) };
      const sourceResult = await client.from("shopping_item_sources").insert(sourcePayload);
      if (sourceResult.error) throw sourceResult.error;
    }

    for (let index = 0; index < processedImages.length; index += 1) {
      const processed = processedImages[index];
      const path = `${tripId}/${itemId}/${userId}/${crypto.randomUUID()}.webp`;
      const imageInsert = await client
        .from("shopping_item_images")
        .insert({
          item_id: itemId,
          storage_path: path,
          file_name: processed.file.name,
          content_type: processed.file.type,
          size_bytes: processed.file.size,
          width: processed.width,
          height: processed.height,
          is_primary: existingImageCount === 0 && index === 0,
          position: existingImageCount + index,
        })
        .select("id")
        .single();
      if (imageInsert.error) throw imageInsert.error;
      insertedImageIds.push(imageInsert.data.id);

      possiblyUploadedPaths.push(path);
      const upload = await client.storage.from("shopping-images").upload(path, processed.file, {
        contentType: "image/webp",
        upsert: false,
      });
      if (upload.error) throw upload.error;
    }

    // For edits, update fields only after every new image is safely stored. An
    // optimistic-lock conflict can then remove those uploads without changing
    // the original item.
    if (editingItem) {
      const update = await client
        .from("shopping_items")
        .update(itemPayload)
        .eq("id", editingItem.id)
        .eq("updated_at", editingItem.updatedAt)
        .select("id")
        .single();
      if (update.error) throw update.error;
    }
  } catch (error) {
    if (possiblyUploadedPaths.length) {
      const cleanupComplete = await removeShoppingImagePaths(client, possiblyUploadedPaths);
      if (!cleanupComplete) {
        throw new Error(
          "O salvamento falhou e os arquivos enviados não puderam ser desfeitos. "
          + "O item foi preservado para permitir uma nova tentativa com segurança.",
        );
      }
    }

    if (createdItem) {
      const itemRollback = await client
        .from("shopping_items")
        .delete()
        .eq("id", itemId)
        .select("id")
        .maybeSingle();
      if (itemRollback.error || !itemRollback.data?.id) {
        throw new Error("O salvamento falhou e o item parcial não pôde ser desfeito. Recarregue a lista antes de tentar novamente.");
      }
    } else if (insertedImageIds.length) {
      const metadataRollback = await client
        .from("shopping_item_images")
        .delete()
        .in("id", insertedImageIds)
        .select("id");
      const rolledBackIds = new Set((metadataRollback.data || []).map((row) => row.id));
      if (metadataRollback.error || insertedImageIds.some((id) => !rolledBackIds.has(id))) {
        throw new Error("O salvamento falhou e os metadados das novas imagens não puderam ser desfeitos. Recarregue a lista antes de tentar novamente.");
      }
    }
    throw error;
  }

  return itemId;
}

export async function deleteShoppingItem(client: SupabaseClient, item: ShoppingItem) {
  const paths = item.images.map((image) => image.storagePath).filter(Boolean);
  if (paths.length) {
    const cleanupComplete = await removeShoppingImagePaths(client, paths);
    if (!cleanupComplete) {
      throw new Error("Não foi possível remover as imagens deste item. Nada foi excluído; tente novamente.");
    }
  }
  // Storage authorization depends on the item still existing, so files must be
  // removed before the database cascade removes their authorization metadata.
  const removal = await client
    .from("shopping_items")
    .delete()
    .eq("id", item.id)
    .select("id")
    .maybeSingle();
  if (removal.error) throw removal.error;
  if (!removal.data?.id) {
    throw new Error("A exclusão não foi confirmada pelo banco. Atualize a lista e tente novamente.");
  }
  return removal.data.id as string;
}
