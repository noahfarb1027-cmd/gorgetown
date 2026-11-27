// Vercel serverless function (deployed as /api/menu): today's real Cornell Dining menu for a dining hall.
// The browser can't call Cornell Dining directly (no CORS), so this proxies + trims it. Cached 1 h at the edge.
const SRC = "https://admin-now.dining.cornell.edu/api/1.0/dining/eateries.json";
export default async function handler(req, res) {
  try {
    const hall = String(req.query?.hall ?? "Morrison").toLowerCase();
    const r = await fetch(SRC, { headers: { accept: "application/json" } });
    const d = await r.json();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const e = (d?.data?.eateries ?? []).find((x) => String(x.name).toLowerCase().includes(hall));
    const day = e?.operatingHours?.find((o) => o.date === today) ?? e?.operatingHours?.[0];
    const items = [];
    for (const ev of day?.events ?? []) for (const c of ev.menu ?? []) for (const i of c.items ?? []) {
      const n = String(i.item ?? "").replace(/\*/g, "").trim();
      if (n && n.length < 60 && !/ticket|seating|purchase|assorted|chef's choice/i.test(n)) items.push({ item: n, category: c.category, meal: ev.descr });
    }
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=21600");
    res.status(200).json({ eatery: e?.name ?? null, date: day?.date ?? today, items: items.slice(0, 120), source: "Cornell Dining (now.dining.cornell.edu)" });
  } catch (err) {
    res.status(200).json({ eatery: null, items: [], error: String(err).slice(0, 120) });
  }
}
