// Formular-Versand über Resend (Kontaktformular + Neuanmeldung).
// Erwartet POST /api/anfrage mit JSON { formular, felder: [{ label, wert }], email, name, website, t }.
// Umgebungsvariablen in Netlify: RESEND_API_KEY (Pflicht), ANFRAGE_AN, ANFRAGE_VON (optional).

const AN = process.env.ANFRAGE_AN || "fahrschule-wachtel@t-online.de";
const VON = process.env.ANFRAGE_VON || "Website Fahrschule Wachtel <anfrage@fahrschule-wachtel.de>";
const FORMULARE = { kontakt: "Anfrage über die Website", anmeldung: "Neuanmeldung über die Website" };

const antwort = (status, daten) =>
  new Response(JSON.stringify(daten), { status, headers: { "content-type": "application/json; charset=utf-8" } });

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const kurz = (s, n) => String(s ?? "").replace(/\r\n?/g, "\n").trim().slice(0, n);

export default async (req) => {
  if (req.method !== "POST") return antwort(405, { ok: false, fehler: "Nur POST" });
  if (!process.env.RESEND_API_KEY) return antwort(503, { ok: false, fehler: "Versand nicht eingerichtet" });

  let d;
  try { d = await req.json(); } catch { return antwort(400, { ok: false, fehler: "Ungültige Anfrage" }); }

  // Spamschutz: verstecktes Feld muss leer sein, Absenden frühestens 3 s nach dem Laden.
  const alter = Date.now() - Number(d.t || 0);
  if (d.website || !(alter > 3000 && alter < 864e5)) return antwort(200, { ok: true });

  const art = FORMULARE[d.formular] ? d.formular : "kontakt";
  const felder = (Array.isArray(d.felder) ? d.felder : []).slice(0, 30)
    .map((f) => ({ label: kurz(f.label, 120), wert: kurz(f.wert, 5000) }))
    .filter((f) => f.label);
  const email = kurz(d.email, 200);
  const name = kurz(d.name, 120).replace(/[\r\n]/g, " ");
  if (!felder.length || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return antwort(400, { ok: false, fehler: "Bitte füllen Sie alle Pflichtfelder aus." });
  }

  const betreff = FORMULARE[art] + (name ? " – " + name : "");
  const text = felder.map((f) => (f.wert.includes("\n") ? `${f.label}:\n${f.wert}` : `${f.label}: ${f.wert}`)).join("\n");
  const html =
    `<h2 style="font-family:sans-serif">${esc(FORMULARE[art])}</h2>` +
    `<table style="font-family:sans-serif;font-size:15px;border-collapse:collapse">` +
    felder.map((f) =>
      `<tr><td style="padding:4px 12px 4px 0;vertical-align:top;color:#555">${esc(f.label)}</td>` +
      `<td style="padding:4px 0;white-space:pre-wrap">${esc(f.wert)}</td></tr>`).join("") +
    `</table><p style="font-family:sans-serif;color:#888;font-size:12px">Gesendet über das Formular auf fahrschule-wachtel.de. „Antworten“ geht direkt an ${esc(email)}.</p>`;

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: VON, to: [AN], reply_to: email, subject: betreff, text, html }),
  });
  if (!r.ok) {
    console.error("Resend-Fehler", r.status, await r.text());
    return antwort(502, { ok: false, fehler: "Versand fehlgeschlagen" });
  }
  return antwort(200, { ok: true });
};

export const config = { path: "/api/anfrage" };
