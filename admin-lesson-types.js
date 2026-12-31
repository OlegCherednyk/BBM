/** Admin updates for lesson_types.intensity. Column already exists in prod. */

export function parseLessonTypeIntensity(value) {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isInteger(n) || n < 1 || n > 3) return null;
  return n;
}

/**
 * @param {import("express").Express} app
 * @param {import("@supabase/supabase-js").SupabaseClient | null} supabaseAdmin
 */
export function registerAdminLessonTypeRoutes(app, supabaseAdmin) {
  app.patch("/api/admin/lesson-types/:id", async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(500).json({ ok: false, error: "Supabase admin client is not configured." });
      }
      const id = String(req.params.id || "").trim();
      if (!id) {
        return res.status(400).json({ ok: false, error: "Немає ідентифікатора напряму." });
      }
      const intensity = parseLessonTypeIntensity(req.body?.intensity);
      if (intensity == null) {
        return res.status(400).json({ ok: false, error: "Складність має бути цілим числом від 1 до 3." });
      }

      const { data, error } = await supabaseAdmin
        .from("lesson_types")
        .update({ intensity })
        .eq("id", id)
        .select("id, slug, name, intensity")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) {
        return res.status(404).json({ ok: false, error: "Напрям не знайдено." });
      }
      return res.status(200).json({ ok: true, lessonType: data });
    } catch (error) {
      console.error("admin lesson-types intensity failed:", error);
      return res.status(500).json({ ok: false, error: error?.message || "Не вдалося зберегти складність." });
    }
  });
}
