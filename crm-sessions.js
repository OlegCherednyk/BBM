import { DateTime } from "luxon";
import { currentOccupancy } from "./crm-rules.js";

export const KYIV_TZ = "Europe/Kyiv";

export function kyivWeekday(dt) {
  const value = dt instanceof DateTime ? dt : DateTime.fromJSDate(new Date(dt), { zone: KYIV_TZ });
  return value.weekday % 7;
}

function parseStartTime(raw) {
  const text = String(raw || "00:00");
  const [hour, minute] = text.split(":").map((part) => Number(part));
  return { hour: hour || 0, minute: minute || 0 };
}

export function listOccurrencePlan({ slots = [], now, days = 14 }) {
  const nowKyiv =
    now instanceof DateTime
      ? now.setZone(KYIV_TZ)
      : DateTime.fromJSDate(now instanceof Date ? now : new Date(now), { zone: KYIV_TZ });
  const startDay = nowKyiv.startOf("day");
  const plan = [];
  for (let offset = 0; offset < Number(days); offset += 1) {
    const day = startDay.plus({ days: offset });
    const weekday = kyivWeekday(day);
    const isoDate = day.toISODate();
    for (const slot of slots) {
      if (Number(slot.day_of_week) !== weekday) continue;
      if (slot.effective_from && isoDate < String(slot.effective_from)) continue;
      if (slot.effective_until && isoDate > String(slot.effective_until)) continue;
      const { hour, minute } = parseStartTime(slot.start_time);
      const startsAtKyiv = day.set({ hour, minute, second: 0, millisecond: 0 });
      if (startsAtKyiv <= nowKyiv) continue;
      plan.push({
        slot,
        startsAtKyiv,
        startsAtIso: startsAtKyiv.toUTC().toISO(),
      });
    }
  }
  plan.sort((a, b) => a.startsAtKyiv.toMillis() - b.startsAtKyiv.toMillis());
  return plan;
}

export function freePlaces({ capacity, bookings = [], onlineWeight = 0.5 }) {
  const occupancy = currentOccupancy(bookings, onlineWeight);
  const cap = Number(capacity) || 0;
  return {
    occupancy,
    free: Math.max(0, Math.round((cap - occupancy) * 10) / 10),
    capacity: cap,
  };
}

function bankKeyFromPlace(place) {
  const raw = `${place?.river_bank || ""} ${place?.name || ""} ${place?.address || ""}`.toLowerCase();
  if (raw.includes("лів") || raw.includes("мішуг") || raw.includes("left")) return "left";
  return "right";
}

export function placeForBank(places, bank) {
  return (places || []).find((place) => bankKeyFromPlace(place) === bank) || null;
}

export async function loadCrmCatalog(supabase) {
  const [slotsRes, placesRes, typesRes] = await Promise.all([
    supabase.from("crm_schedule_slots").select("*"),
    supabase.from("places").select("*"),
    supabase.from("lesson_types").select("*"),
  ]);
  if (slotsRes.error) throw new Error(slotsRes.error.message);
  if (placesRes.error) throw new Error(placesRes.error.message);
  if (typesRes.error) throw new Error(typesRes.error.message);
  return {
    slots: slotsRes.data || [],
    places: placesRes.data || [],
    lessonTypes: typesRes.data || [],
  };
}

export async function ensurePracticeSessions({ supabase, now = new Date(), days = 14 }) {
  const catalog = await loadCrmCatalog(supabase);
  const plan = listOccurrencePlan({ slots: catalog.slots, now, days });
  const typesBySlug = new Map(catalog.lessonTypes.map((row) => [row.slug, row]));
  const created = [];

  for (const item of plan) {
    const place = placeForBank(catalog.places, item.slot.river_bank);
    const lessonType = typesBySlug.get(item.slot.lesson_type_slug);
    const row = {
      schedule_slot_id: item.slot.id,
      place_id: place?.id || null,
      lesson_type_id: lessonType?.id || null,
      starts_at: item.startsAtIso,
      capacity: Number(place?.capacity) || (item.slot.river_bank === "left" ? 8 : 6),
      status: "booking",
    };
    const existing = await supabase
      .from("practice_sessions")
      .select("*")
      .eq("schedule_slot_id", item.slot.id)
      .eq("starts_at", item.startsAtIso)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data) {
      created.push(existing.data);
      continue;
    }
    const inserted = await supabase.from("practice_sessions").insert(row).select("*").single();
    if (inserted.error) {
      const again = await supabase
        .from("practice_sessions")
        .select("*")
        .eq("schedule_slot_id", item.slot.id)
        .eq("starts_at", item.startsAtIso)
        .maybeSingle();
      if (again.data) {
        created.push(again.data);
        continue;
      }
      throw new Error(inserted.error.message);
    }
    created.push(inserted.data);
  }

  return { sessions: created, catalog };
}

export async function listUpcomingSessions({
  supabase,
  now = new Date(),
  days = 14,
  onlineWeight = 0.5,
}) {
  await ensurePracticeSessions({ supabase, now, days });
  const nowIso = (now instanceof Date ? now : new Date(now)).toISOString();
  const until = DateTime.fromJSDate(now instanceof Date ? now : new Date(now), { zone: KYIV_TZ })
    .plus({ days })
    .toUTC()
    .toISO();
  const sessionsRes = await supabase
    .from("practice_sessions")
    .select("*")
    .gte("starts_at", nowIso)
    .lte("starts_at", until);
  if (sessionsRes.error) throw new Error(sessionsRes.error.message);
  const sessions = (sessionsRes.data || [])
    .filter((row) => row.status !== "cancelled")
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  const bookingsRes = await supabase.from("bookings").select("*");
  if (bookingsRes.error) throw new Error(bookingsRes.error.message);
  const bookings = bookingsRes.data || [];
  const catalog = await loadCrmCatalog(supabase);
  const typesById = new Map(catalog.lessonTypes.map((row) => [row.id, row]));
  const placesById = new Map(catalog.places.map((row) => [row.id, row]));
  const slotsById = new Map(catalog.slots.map((row) => [row.id, row]));
  const teachersRes = await supabase.from("teachers").select("id, name");
  const teachersById = new Map((teachersRes.data || []).map((row) => [row.id, row]));

  return sessions.map((session) => {
    const sessionBookings = bookings.filter((row) => row.session_id === session.id);
    const places = freePlaces({
      capacity: session.capacity,
      bookings: sessionBookings,
      onlineWeight,
    });
    const lessonType = typesById.get(session.lesson_type_id) || null;
    const place = placesById.get(session.place_id) || null;
    const slot = slotsById.get(session.schedule_slot_id) || null;
    const teacher = teachersById.get(session.teacher_id) || null;
    return {
      ...session,
      lessonType,
      place,
      slot,
      teacher,
      bookings: sessionBookings,
      occupancy: places.occupancy,
      free: places.free,
    };
  });
}
