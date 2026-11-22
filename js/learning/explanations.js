// Explanation templates for the error taxonomy (content data in packs/explanations.json).
let data = null;

export async function loadExplanations() {
  if (data) return data;
  const res = await fetch("packs/explanations.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load packs/explanations.json (" + res.status + ")");
  data = await res.json();
  return data;
}

export const typeInfo = t => (data && data.types[t]) || { icon: "•", en: t, vi: t };

// The template id used for an error type in an exercise kind (falls back to the type's default).
export function templateId(type, kind) {
  const id = type + "." + kind;
  return data && data.templates[id] ? id : type + ".default";
}

export function template(id) { return (data && data.templates[id]) || null; }

// Fills {got}, {expected} and {meaning} in one template text.
export function fill(text, slots) {
  return String(text || "").replace(/\{(got|expected|meaning)\}/g, (m, k) => (slots[k] ? String(slots[k]) : "…"))
    .replace(/([?!.])([”"]?)\./g, "$1$2");
}
