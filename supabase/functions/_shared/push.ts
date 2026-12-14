import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

export const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "https://example.github.io",
  Deno.env.get("VAPID_PUBLIC")!,
  Deno.env.get("VAPID_PRIVATE")!,
);

export type Item = { id: string; name: string; dose?: string; time: string; stock?: number | null; refill?: string | null };

/** Restliche Portionen: Vorrat minus Einnahmen an Tagen nach dem Auffüllen. */
export function left(i: Item, days: { day: string; taken: string[] }[]): number | null {
  if (i.stock == null || !i.refill) return null;
  return i.stock - days.filter((d) => d.day > i.refill! && d.taken.includes(i.id)).length;
}

/** Schickt eine Mitteilung an alle gespeicherten Geräte; entfernt abgelaufene. */
export async function pushAll(payload: { title: string; body: string; tag?: string }) {
  const { data: subs } = await sb.from("supp_push_subs").select("endpoint, sub");
  let ok = 0;
  const errors: string[] = [];
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from("supp_push_subs").delete().eq("endpoint", s.endpoint);
      errors.push(String(code ?? (e as Error).message));
    }
  }
  return { sent: ok, total: subs?.length ?? 0, errors };
}

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-app-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
