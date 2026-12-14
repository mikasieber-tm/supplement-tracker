import { json, left, pushAll, sb, type Item } from "../_shared/push.ts";

// Wird von pg_cron jede Minute aufgerufen. Erste Mitteilung zur Uhrzeit einer Gruppe,
// zweite nach `nag` Minuten, falls dort noch etwas offen ist (je bis 10 Min. Nachlauf).
const CRON_SECRET = Deno.env.get("CRON_SECRET")!;

Deno.serve(async (req) => {
  if (req.headers.get("x-cron") !== CRON_SECRET) return json({ error: "nope" }, 401);

  const { data: cfg } = await sb.from("supp_config").select("items, tz, nag").eq("id", 1).maybeSingle();
  if (!cfg) return json({ skipped: "no config" });
  const items = (cfg.items ?? []) as Item[];
  const tz = cfg.tz || "Europe/Berlin";
  const nag = cfg.nag ?? 60;

  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  const today = `${p.year}-${p.month}-${p.day}`;
  const nowMin = +p.hour * 60 + +p.minute;
  const near = (m: number) => nowMin >= m && nowMin - m <= 10;

  const slots: { t: string; second: boolean }[] = [];
  for (const t of new Set(items.map((i) => i.time))) {
    const m = +t.slice(0, 2) * 60 + +t.slice(3, 5);
    if (near(m)) slots.push({ t, second: false });
    if (nag > 0 && m + nag < 24 * 60 && near(m + nag)) slots.push({ t, second: true });
  }
  if (!slots.length) return json({ now: `${today} ${p.hour}:${p.minute}`, due: 0 });

  const refills = items.map((i) => i.refill).filter(Boolean).sort();
  const since = refills[0] && refills[0]! < today ? refills[0]! : today;
  const { data: days } = await sb.from("supp_days").select("day, taken").gte("day", since);
  const all = (days ?? []) as { day: string; taken: string[] }[];
  const taken = new Set<string>(all.find((d) => d.day === today)?.taken ?? []);

  const out = [];
  for (const { t, second } of slots) {
    const ins = await sb.from("supp_sent").insert({ key: `${today} ${t}${second ? " 2" : ""}` });
    if (ins.error) continue; // schon verschickt
    const open = items.filter((i) => i.time === t && !taken.has(i.id));
    if (!open.length) continue;
    const names = open.map((i) => i.name);
    const list = names.length > 1 ? names.slice(0, -1).join(", ") + " & " + names.at(-1) : names[0];
    const low = open.map((i) => ({ i, n: left(i, all) })).filter((x) => x.n !== null && x.n <= 7)
      .map(({ i, n }) => n! <= 0 ? `${i.name} ist aufgebraucht – nachkaufen.` : `${i.name} reicht noch ${n} ${n === 1 ? "Tag" : "Tage"} – nachkaufen.`);
    const title = second ? `${list} noch offen` : `${list} nehmen`;
    const body = [second ? "Du hast es noch nicht abgehakt." : "Danach in der App abhaken.", ...low].join(" ");
    out.push({ t, second, ...(await pushAll({ title, body, tag: `remind-${t}` })) });
  }
  await sb.from("supp_sent").delete().lt("at", new Date(Date.now() - 3 * 864e5).toISOString());
  return json({ today, out });
});
