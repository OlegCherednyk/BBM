/** In-memory stand-in for Supabase used by CRM bot and booking tests. */

import { canAcceptBooking, evaluateCancellation } from "./crm-rules.js";

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function newId(prefix, n) {
  return `${prefix}-${n}`;
}

export function createMemoryCrmDb() {
  const tables = {
    students: [],
    app_settings: [],
    places: [],
    lesson_types: [],
    crm_schedule_slots: [],
    practice_sessions: [],
    bookings: [],
    subscriptions: [],
    subscription_plans: [],
    student_preferences: [],
    bot_deliveries: [],
    teachers: [],
    visits: [],
  };
  let seq = 1;
  let lock = Promise.resolve();

  function withLock(fn) {
    const run = lock.then(fn, fn);
    lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function rows(table) {
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function matches(row, filters) {
    return filters.every((fn) => fn(row));
  }

  function from(table) {
    const state = {
      action: "select",
      payload: null,
      filters: [],
      limit: null,
      wantSingle: false,
      wantMaybe: false,
      upsertOnConflict: null,
    };

    const builder = {
      select() {
        return builder;
      },
      insert(payload) {
        state.action = "insert";
        state.payload = payload;
        return builder;
      },
      update(payload) {
        state.action = "update";
        state.payload = payload;
        return builder;
      },
      upsert(payload, opts = {}) {
        state.action = "upsert";
        state.payload = payload;
        state.upsertOnConflict = opts.onConflict || null;
        return builder;
      },
      eq(column, value) {
        state.filters.push((row) => String(row[column]) === String(value));
        return builder;
      },
      in(column, values) {
        const set = new Set((values || []).map((value) => String(value)));
        state.filters.push((row) => set.has(String(row[column])));
        return builder;
      },
      gte(column, value) {
        state.filters.push((row) => String(row[column]) >= String(value));
        return builder;
      },
      lte(column, value) {
        state.filters.push((row) => String(row[column]) <= String(value));
        return builder;
      },
      gt(column, value) {
        state.filters.push((row) => String(row[column]) > String(value));
        return builder;
      },
      order() {
        return builder;
      },
      limit(n) {
        state.limit = n;
        return builder;
      },
      maybeSingle() {
        state.wantMaybe = true;
        return execute();
      },
      single() {
        state.wantSingle = true;
        return execute();
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      const list = rows(table);
      try {
        if (state.action === "select") {
          let found = list.filter((row) => matches(row, state.filters)).map(clone);
          if (state.limit != null) found = found.slice(0, state.limit);
          if (state.wantSingle || state.wantMaybe) {
            if (found.length === 0) {
              return state.wantMaybe
                ? { data: null, error: null }
                : { data: null, error: { message: "not found" } };
            }
            return { data: found[0], error: null };
          }
          return { data: found, error: null };
        }

        if (state.action === "insert") {
          const incoming = Array.isArray(state.payload) ? state.payload : [state.payload];
          const inserted = incoming.map((row) => {
            const next = { id: row.id || newId(table, seq++), ...clone(row) };
            list.push(next);
            return clone(next);
          });
          const data = state.wantSingle || state.wantMaybe ? inserted[0] : inserted;
          return { data, error: null };
        }

        if (state.action === "update") {
          const updated = [];
          for (const row of list) {
            if (!matches(row, state.filters)) continue;
            Object.assign(row, clone(state.payload));
            updated.push(clone(row));
          }
          const data = state.wantSingle || state.wantMaybe ? updated[0] || null : updated;
          return { data, error: null };
        }

        if (state.action === "upsert") {
          const incoming = Array.isArray(state.payload) ? state.payload : [state.payload];
          const keys = String(state.upsertOnConflict || "id")
            .split(",")
            .map((key) => key.trim())
            .filter(Boolean);
          const saved = incoming.map((row) => {
            const existing = list.find((item) =>
              keys.every((key) => String(item[key]) === String(row[key])),
            );
            if (existing) {
              Object.assign(existing, clone(row));
              return clone(existing);
            }
            const next = { id: row.id || newId(table, seq++), ...clone(row) };
            list.push(next);
            return clone(next);
          });
          const data = state.wantSingle || state.wantMaybe ? saved[0] : saved;
          return { data, error: null };
        }

        return { data: null, error: { message: "unsupported" } };
      } catch (error) {
        return { data: null, error: { message: error.message } };
      }
    }

    return builder;
  }

  async function rpc(name, args = {}) {
    if (name === "crm_book_practice") {
      return withLock(() => bookInMemory(args));
    }
    if (name === "crm_cancel_booking") {
      return withLock(() => cancelInMemory(args));
    }
    return { data: null, error: { message: `unknown rpc ${name}` } };
  }

  function bookInMemory(args) {
    const session = tables.practice_sessions.find((row) => row.id === args.p_session_id);
    if (!session) return { data: { ok: false, reason: "session_not_found" }, error: null };
    if (!["booking", "confirmed"].includes(session.status)) {
      return { data: { ok: false, reason: "session_closed" }, error: null };
    }
    const now = args.p_now ? new Date(args.p_now) : new Date();
    if (new Date(session.starts_at).getTime() <= now.getTime()) {
      return { data: { ok: false, reason: "already_started" }, error: null };
    }
    const existing = tables.bookings.find(
      (row) => row.student_id === args.p_student_id && row.session_id === args.p_session_id,
    );
    if (existing?.status === "booked") {
      return { data: { ok: false, reason: "already_booked", booking_id: existing.id }, error: null };
    }
    const occupying = tables.bookings.filter(
      (row) => row.session_id === args.p_session_id && ["booked", "attended"].includes(row.status),
    );
    const format = args.p_format;
    const check = canAcceptBooking({
      bookings: occupying,
      format,
      online: format === "online",
      capacity: session.capacity,
      onlineWeight: args.p_online_weight ?? 0.5,
    });
    if (!check.ok) {
      return { data: { ok: false, reason: "capacity", occupancy: check.occupancy }, error: null };
    }
    const paymentStatus =
      args.p_payment_status || (format === "subscription" ? "not_required" : "unpaid");
    if (existing) {
      Object.assign(existing, {
        format,
        status: "booked",
        online: format === "online",
        subscription_id: args.p_subscription_id || null,
        payment_status: paymentStatus,
        burns_visit: false,
        booked_at: now.toISOString(),
        cancelled_at: null,
      });
      return { data: { ok: true, booking_id: existing.id, booking: clone(existing) }, error: null };
    }
    const booking = {
      id: newId("booking", seq++),
      student_id: args.p_student_id,
      session_id: args.p_session_id,
      format,
      status: "booked",
      online: format === "online",
      subscription_id: args.p_subscription_id || null,
      payment_status: paymentStatus,
      burns_visit: false,
      booked_at: now.toISOString(),
      cancelled_at: null,
    };
    tables.bookings.push(booking);
    return { data: { ok: true, booking_id: booking.id, booking: clone(booking) }, error: null };
  }

  function cancelInMemory(args) {
    const booking = tables.bookings.find(
      (row) =>
        row.student_id === args.p_student_id &&
        row.session_id === args.p_session_id &&
        row.status === "booked",
    );
    if (!booking) return { data: { ok: false, reason: "not_booked" }, error: null };
    const session = tables.practice_sessions.find((row) => row.id === args.p_session_id);
    if (!session) return { data: { ok: false, reason: "session_not_found" }, error: null };
    const verdict = evaluateCancellation({
      startsAt: session.starts_at,
      cancelledAt: args.p_cancelled_at || new Date().toISOString(),
      cancelHours: args.p_cancel_hours ?? 24,
    });
    if (!verdict.inTime && !args.p_confirm_late) {
      return {
        data: { ok: false, reason: "late_needs_confirm", inTime: false, burnsVisit: true },
        error: null,
      };
    }
    booking.status = "cancelled";
    booking.cancelled_at = args.p_cancelled_at || new Date().toISOString();
    booking.burns_visit = verdict.burnsVisit;
    return {
      data: {
        ok: true,
        inTime: verdict.inTime,
        burnsVisit: verdict.burnsVisit,
        booking_id: booking.id,
        booking: clone(booking),
      },
      error: null,
    };
  }

  return { tables, from, rpc };
}
