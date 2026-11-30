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

  const titel = art === "anmeldung" ? "Neue Anmeldung" : "Neue Anfrage";
  const betreff = (art === "anmeldung" ? "Neue Anmeldung" : "Neue Anfrage") + (name ? " – " + name : "") + " (Website)";
  const zeit = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "full", timeStyle: "short" }) + " Uhr";

  // Kurze, lesbare Beschriftungen für die Mail
  const KURZ = [
    [/^Bitte wählen Sie hier Ihre Sprache/i, "Sprache der Prüfungsbögen"],
    [/^Datenschutzerkl/i, "Datenschutz"],
    [/^Ja, ich habe die Datenschutz/i, "Datenschutz"],
    [/^Email$/i, "E-Mail"],
    [/^Strasse$/i, "Straße"],
  ];
  const beschriftung = (l) => (KURZ.find(([re]) => re.test(l)) || [null, l])[1];
  let zeilen = felder
    .map((f) => ({ label: beschriftung(f.label), wert: f.wert }))
    .filter((f) => f.wert !== "")
    .map((f) => (f.label === "Datenschutz" && f.wert === "Ja" ? { ...f, wert: "Zur Kenntnis genommen und zugestimmt" } : f));

  // Anmeldung: Name und Anschrift zusammenfassen, sinnvolle Reihenfolge
  if (art === "anmeldung") {
    const w = (l) => (zeilen.find((f) => f.label.toLowerCase() === l.toLowerCase()) || {}).wert || "";
    const sortiert = [
      { label: "Name", wert: [w("Vorname"), w("Nachname")].filter(Boolean).join(" ") },
      { label: "Handynummer", wert: w("Handynummer") },
      { label: "Telefonnummer", wert: w("Telefonnummer") },
      { label: "E-Mail", wert: w("E-Mail") },
      { label: "Anschrift", wert: [w("Straße"), [w("PLZ"), w("Stadt")].filter(Boolean).join(" ")].filter(Boolean).join(", ") },
      { label: "Benutzername", wert: w("Benutzername") },
      { label: "Sprache der Prüfungsbögen", wert: w("Sprache der Prüfungsbögen") },
    ];
    const bekannt = ["vorname", "nachname", "handynummer", "telefonnummer", "e-mail", "straße", "plz", "stadt", "benutzername", "sprache der prüfungsbögen"];
    zeilen = sortiert.concat(zeilen.filter((f) => !bekannt.includes(f.label.toLowerCase()))).filter((f) => f.wert);
  }

  const telefon = (felder.find((f) => /handy/i.test(f.label)) || felder.find((f) => /telefon/i.test(f.label)) || {}).wert || "";
  const telLink = telefon.replace(/[^\d+]/g, "");

  const text = [titel + " über fahrschule-wachtel.de", zeit, ""]
    .concat(zeilen.map((f) => (f.wert.includes("\n") ? `${f.label}:\n${f.wert}` : `${f.label}: ${f.wert}`)))
    .concat(["", "Auf diese E-Mail antworten = Antwort direkt an " + email]).join("\n");

  const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const knopf = (href, label, gelb) =>
    `<a href="${esc(href)}" style="${F};display:inline-block;padding:12px 20px;margin:0 8px 8px 0;border-radius:999px;font-size:15px;font-weight:700;text-decoration:none;${gelb ? "background:#FFCC00;color:#111111" : "background:#111111;color:#ffffff"}">${esc(label)}</a>`;
  const zeileHtml = (f) => {
    const lang = f.wert.includes("\n") || f.wert.length > 80;
    const wert = lang
      ? `<div style="${F};font-size:16px;line-height:1.55;color:#1C1C1C;white-space:pre-wrap;background:#F6F6F3;border-radius:10px;padding:14px 16px">${esc(f.wert)}</div>`
      : `<div style="${F};font-size:17px;line-height:1.4;color:#111111;font-weight:600">${esc(f.wert)}</div>`;
    return `<tr><td style="padding:14px 0;border-bottom:1px solid #EDEDE8">
      <div style="${F};font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#7A7A72;margin-bottom:4px">${esc(f.label)}</div>${wert}</td></tr>`;
  };

  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)}</title></head>
<body style="margin:0;padding:0;background:#F2F2EE">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2EE"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #E4E4E0">
  <tr><td style="background:#FFCC00;padding:22px 28px">
    <div style="${F};font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#111111">Fahrschule</div>
    <div style="${F};font-size:28px;font-weight:800;letter-spacing:.02em;color:#D6001C;line-height:1.1">WACHTEL</div>
  </td></tr>
  <tr><td style="padding:26px 28px 6px">
    <div style="${F};display:inline-block;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#D6001C;background:#FDECEE;border-radius:999px;padding:5px 12px">Über die Website</div>
    <h1 style="${F};margin:12px 0 4px;font-size:26px;line-height:1.2;color:#111111">${esc(titel)}${name ? " von " + esc(name) : ""}</h1>
    <div style="${F};font-size:14px;color:#7A7A72">${esc(zeit)}</div>
  </td></tr>
  <tr><td style="padding:18px 28px 6px">
    ${knopf("mailto:" + email + "?subject=" + encodeURIComponent("Re: " + betreff), "Per E-Mail antworten", true)}${telLink ? knopf("tel:" + telLink, "Anrufen: " + telefon, false) : ""}
  </td></tr>
  <tr><td style="padding:4px 28px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${zeilen.map(zeileHtml).join("")}</table></td></tr>
  <tr><td style="padding:18px 28px 24px;background:#FAFAF7;border-top:1px solid #EDEDE8">
    <div style="${F};font-size:13px;line-height:1.5;color:#7A7A72">Gesendet über das Formular auf fahrschule-wachtel.de. Wenn Sie auf diese E-Mail antworten, geht die Antwort direkt an ${esc(email)}.</div>
  </td></tr>
</table></td></tr></table></body></html>`;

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
