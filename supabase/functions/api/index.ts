import { cors, json, pushAll, sb, type Item } from "../_shared/push.ts";

const APP_KEY = Deno.env.get("APP_KEY")!;
const isDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s: unknown) => typeof s === "string" && /^\d{2}:\d{2}$/.test(s);
const str = (s: unknown, n = 80) => String(s ?? "").slice(0, n);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.headers.get("x-app-key") !== APP_KEY) return json({ error: "Falscher Zugangscode" }, 401);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  switch (b.op) {
    case "state": {
      const since = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
      const [c, d] = await Promise.all([
        sb.from("supp_config").select("items, tz, nag").eq("id", 1).maybeSingle(),
        sb.from("supp_days").select("day, taken").gte("day", since),
      ]);
      if (c.error || d.error) return json({ error: (c.error ?? d.error)!.message }, 500);
      const days: Record<string, string[]> = {};
      for (const r of d.data ?? []) if (r.taken?.length) days[r.day] = r.taken;
      return json({ items: c.data?.items ?? [], tz: c.data?.tz ?? "Europe/Berlin", nag: c.data?.nag ?? 60, days });
    }
    case "day": {
      if (!isDay(b.day) || !Array.isArray(b.taken)) return json({ error: "bad day" }, 400);
      const taken = [...new Set(b.taken.map((x) => str(x, 40)))].slice(0, 50);
      const r = taken.length
        ? await sb.from("supp_days").upsert({ day: b.day, taken })
        : await sb.from("supp_days").delete().eq("day", b.day);
      return r.error ? json({ error: r.error.message }, 500) : json({ ok: true });
    }
    case "cfg": {
      if (!Array.isArray(b.items)) return json({ error: "bad items" }, 400);
      const items: Item[] = b.items.slice(0, 50).map((i: Record<string, unknown>) => ({
        id: str(i.id, 40), name: str(i.name), dose: str(i.dose), time: isTime(i.time) ? String(i.time) : "08:00",
        stock: typeof i.stock === "number" && isFinite(i.stock) && i.stock >= 0 && i.stock < 100000 ? Math.round(i.stock) : null,
        refill: isDay(i.refill) ? String(i.refill) : null,
      }));
      const nag = [0, 30, 60, 90, 120, 180].includes(Number(b.nag)) ? Number(b.nag) : 60;
      const tz = typeof b.tz === "string" && b.tz.length < 60 ? b.tz : "Europe/Berlin";
      const r = await sb.from("supp_config").upsert({ id: 1, items, tz, nag, updated_at: new Date().toISOString() });
      return r.error ? json({ error: r.error.message }, 500) : json({ ok: true });
    }
    case "sub": {
      const s = b.sub as { endpoint?: string; keys?: unknown } | undefined;
      if (!s?.endpoint?.startsWith("https://") || !s.keys) return json({ error: "bad sub" }, 400);
      const r = await sb.from("supp_push_subs").upsert({ endpoint: s.endpoint, sub: s });
      return r.error ? json({ error: r.error.message }, 500) : json({ ok: true });
    }
    case "unsub": {
      await sb.from("supp_push_subs").delete().eq("endpoint", str(b.endpoint, 1000));
      return json({ ok: true });
    }
    case "test":
      return json(await pushAll({ title: "Test-Mitteilung", body: "Mitteilungen funktionieren.", tag: "test" }));
    default:
      return json({ error: "unknown op" }, 400);
  }
});
