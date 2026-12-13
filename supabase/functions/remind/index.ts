import { json, pushAll, sb, type Item } from "../_shared/push.ts";

// Wird von pg_cron jede Minute aufgerufen. Schickt eine Mitteilung, wenn die Uhrzeit
// einer Gruppe erreicht ist (bis 10 Min. Nachlauf) und dort noch etwas offen ist.
const CRON_SECRET = Deno.env.get("CRON_SECRET")!;

Deno.serve(async (req) => {
  if (req.headers.get("x-cron") !== CRON_SECRET) return json({ error: "nope" }, 401);

  const { data: cfg } = await sb.from("supp_config").select("items, tz").eq("id", 1).maybeSingle();
  if (!cfg) return json({ skipped: "no config" });
  const items = (cfg.items ?? []) as Item[];
  const tz = cfg.tz || "Europe/Berlin";

  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  const today = `${p.year}-${p.month}-${p.day}`;
  const nowMin = +p.hour * 60 + +p.minute;

  const times = [...new Set(items.map((i) => i.time))].filter((t) => {
    const m = +t.slice(0, 2) * 60 + +t.slice(3, 5);
    return nowMin >= m && nowMin - m <= 10;
  });
  if (!times.length) return json({ now: `${today} ${p.hour}:${p.minute}`, due: 0 });

  const { data: day } = await sb.from("supp_days").select("taken").eq("day", today).maybeSingle();
  const taken = new Set<string>(day?.taken ?? []);
  const out = [];
  for (const t of times) {
    const ins = await sb.from("supp_sent").insert({ key: `${today} ${t}` });
    if (ins.error) continue; // schon verschickt
    const open = items.filter((i) => i.time === t && !taken.has(i.id));
    if (!open.length) continue;
    const names = open.map((i) => i.name);
    const title = (names.length > 1 ? names.slice(0, -1).join(", ") + " & " + names.at(-1) : names[0]) + " nehmen";
    out.push({ t, ...(await pushAll({ title, body: "Danach in der App abhaken.", tag: `remind-${t}` })) });
  }
  await sb.from("supp_sent").delete().lt("at", new Date(Date.now() - 3 * 864e5).toISOString());
  return json({ today, out });
});
