import type { supabase } from "../../lib/supabase.ts";

type SupabaseClient = typeof supabase;

/** Creates a short-lived URL for an authorized preview or download. */
export async function createBookingAttachmentSignedUrl(
  client: SupabaseClient,
  storagePath: string,
  options: { expiresIn: number; downloadFileName?: string },
) {
  const { data, error } = await client.storage
    .from("booking-attachments")
    .createSignedUrl(
      storagePath,
      options.expiresIn,
      options.downloadFileName ? { download: options.downloadFileName } : undefined,
    );
  if (error) throw error;
  return data.signedUrl;
}
