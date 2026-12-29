"use strict";
const API = "https://creativecommons.tankerkoenig.de/json/list.php";
const GEO = "https://nominatim.openstreetmap.org/search";
const UMWEG = 1.3; // Tankerkönig liefert Luftlinie; die Straße ist im Schnitt etwa 30 % länger
const $ = id => document.getElementById(id);
const FUEL = { e5: "Super E5", e10: "Super E10", diesel: "Diesel" };
const st = Object.assign({ key: "", fuel: "e5", rad: "5", sort: "price", onlyopen: true, litres: 40, cons: 7, favs: [], place: null }, load());
const PAUSE = 60000, FRISCH = 300000; // Tankerkönig erlaubt eine Anfrage pro Minute
let stations = [], fetched = null, demo = false, run = 0, timer = 0;

function load() { try { return JSON.parse(localStorage.getItem("tankpreise")) || {}; } catch { return {}; } }
function save() { try { localStorage.setItem("tankpreise", JSON.stringify(st)); } catch {} }
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const num = (n, d) => n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const euro = n => num(n, 2) + " €";
function price(p) { // 1.659 -> 1,65 mit hochgestellter 9
  const t = num(p, 3);
  return `<span class="p"><span aria-hidden="true">${t.slice(0, -1)}<sup>${t.slice(-1)}</sup></span><span style="position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden">${t} Euro</span></span>`;
}
const cost = s => s.p * st.litres;
const total = s => s.p * (st.litres + 2 * s.dist * UMWEG * st.cons / 100);

function say(text, bad) { $("status").hidden = !text; $("status").textContent = text || ""; $("status").classList.toggle("err", !!bad); }

async function getJSON(url) {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error(navigator.onLine === false ? "Du bist offline. Verbinde dich mit dem Internet und versuche es noch einmal." : "Der Dienst antwortet nicht. Versuche es gleich noch einmal."); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error((j && j.message) || (r.status === 429 || r.status === 503 ? "Zu viele Anfragen. Warte eine Minute und versuche es noch einmal." : `Der Dienst meldet einen Fehler (${r.status}).`));
  return j;
}

function demoStations() {
  const names = ["Musterstation Nord", "Beispiel-Tank", "Musterstation Süd", "Demo-Tankhof", "Beispiel-Autohof", "Musterstation West"];
  return names.map((n, i) => ({ id: "demo-" + i, brand: n, street: "Beispielstraße", houseNumber: String(3 + i * 7), postCode: "00000", place: "Musterort",
    dist: [1.2, 0.6, 3.4, 2.1, 4.7, 1.8][i], e5: [1.779, 1.859, 1.739, 1.799, 1.729, 1.819][i], e10: [1.719, 1.799, 1.679, 1.739, 1.669, null][i], diesel: [1.659, 1.729, 1.629, 1.689, 1.609, 1.699][i], isOpen: i !== 3 }));
}

// Lädt immer 25 km (Maximum); Umkreis, Sorte und Filter wirken lokal und kosten keine Anfrage.
function cached() { try { return JSON.parse(localStorage.getItem("tankpreise-daten")) || {}; } catch { return {}; } }
async function refresh(force) {
  const my = ++run; clearTimeout(timer); $("reload").disabled = false;
  if (!st.key) { demo = true; stations = demoStations(); fetched = null; say(""); return render(); }
  demo = false;
  if (!st.place) { stations = []; fetched = null; say("Gib eine Postleitzahl oder einen Ort ein oder verwende deinen Standort."); return render(); }
  const c = cached(), alt = Date.now() - (c.time || 0), ort = st.place.lat + "," + st.place.lng;
  if (c.ort === ort && c.stations && alt >= 0 && alt < (force === true ? PAUSE : FRISCH)) {
    stations = c.stations; fetched = new Date(c.time); render();
    if (force === true) { const s = Math.ceil((PAUSE - alt) / 1000); say(`Diese Preise sind gerade erst geladen. In ${s} Sekunden kannst du wieder aktualisieren.`); }
    return;
  }
  const warte = PAUSE - (Date.now() - (st.last || 0));
  if (warte > 0 && warte <= PAUSE) {
    stations = []; fetched = null; render();
    say(`Tankerkönig erlaubt eine Abfrage pro Minute. Die Preise für ${st.place.name} kommen automatisch in ${Math.ceil(warte / 1000)} Sekunden.`);
    timer = setTimeout(refresh, Math.min(warte, 1000)); return;
  }
  st.last = Date.now(); save();
  $("reload").disabled = true; say("Preise werden geladen …");
  try {
    const q = new URLSearchParams({ lat: st.place.lat, lng: st.place.lng, rad: "25", sort: "dist", type: "all", apikey: st.key });
    const j = await getJSON(API + "?" + q);
    if (my !== run) return;
    if (!j.ok) throw new Error("Tankerkönig meldet: " + (j.message || "unbekannter Fehler"));
    stations = j.stations || []; fetched = new Date(); say("");
    try { localStorage.setItem("tankpreise-daten", JSON.stringify({ ort, time: +fetched, stations })); } catch {}
  } catch (e) {
    if (my !== run) return;
    stations = []; fetched = null; say(e.message, true); // nie alte Preise unter einem neuen Ort zeigen
  } finally { if (my === run) $("reload").disabled = false; }
  render();
}

function render() {
  document.querySelectorAll("[data-fuel]").forEach(b => b.setAttribute("aria-pressed", b.dataset.fuel === st.fuel));
  $("demo").hidden = !demo;
  const priced = stations.map(s => ({ ...s, p: s[st.fuel] })).filter(s => typeof s.p === "number" && s.p > 0 && s.dist <= +st.rad);
  const shown = priced.filter(s => (!st.onlyopen || s.isOpen) && (!$("onlyfav").checked || st.favs.includes(s.id)));
  const by = { price: s => s.p, dist: s => s.dist, total }[st.sort];
  shown.sort((a, b) => by(a) - by(b) || a.dist - b.dist);
  const open = shown.filter(s => s.isOpen), best = open.length ? open.reduce((a, b) => b.p < a.p || (b.p === a.p && b.dist < a.dist) ? b : a) : null;
  $("best").hidden = !best;
  if (best) $("best").innerHTML = `<div><p>Am günstigsten</p><h2>${esc(best.brand || best.name)}</h2><p>${num(best.dist, 1)} km entfernt</p></div>${price(best.p)}`;
  $("head").hidden = !demo && !fetched;
  $("reload").hidden = demo;
  $("where").textContent = demo ? "Musterort" : st.place ? st.place.name : "";
  $("when").textContent = fetched ? "Stand " + fetched.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr" : "";
  $("list").hidden = !shown.length;
  $("list").innerHTML = shown.map(s => {
    const diff = best ? Math.round((s.p - best.p) * 1000) / 10 : 0, fav = st.favs.includes(s.id), name = esc(s.brand || s.name);
    const ziel = demo ? "" : `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.lat + "," + s.lng)}" aria-label="Route zu ${name}">Route</a>`;
    return `<li class="${s.isOpen ? "" : "closed"}"><div><h3>${name}</h3><p class="soft">${esc(s.street)} ${esc(s.houseNumber)}, ${esc(s.place)}</p><p class="soft">${num(s.dist, 1)} km${s.isOpen ? "" : ", geschlossen"}</p></div>
<div class="right">${price(s.p)}<p class="soft">${diff > 0 ? "+" + num(diff, diff % 1 ? 1 : 0) + " ct" : s.isOpen ? "Bestpreis" : ""}</p><p class="soft">${euro(st.sort === "total" ? total(s) : cost(s))}</p></div>
<div class="acts">${ziel}<button type="button" data-fav="${esc(s.id)}" aria-pressed="${fav}" aria-label="${name} merken">${fav ? "Gemerkt" : "Merken"}</button></div></li>`;
  }).join("");
  if ((demo || fetched) && !shown.length) say(!stations.some(s => s.dist <= +st.rad) ? "Keine Tankstelle in diesem Umkreis. Wähle einen größeren Umkreis." : `Keine passende Tankstelle für ${FUEL[st.fuel]}. Ändere die Filter oder den Umkreis.`);
  else if (demo || fetched) say("");
  $("calc").textContent = st.sort === "total"
    ? `Euro-Beträge: ${num(st.litres, 0)} Liter plus Hin- und Rückweg bei ${num(st.cons, 1)} l/100 km. Die Strecke ist geschätzt (Luftlinie plus 30 %).`
    : `Euro-Beträge: Kosten für ${num(st.litres, 0)} Liter.`;
}

$("find").onsubmit = async e => {
  e.preventDefault();
  const q = $("q").value.trim(); if (!q) return;
  if (!st.key) return openSettings();
  const my = ++run; say("Ort wird gesucht …");
  try {
    const p = new URLSearchParams({ format: "jsonv2", limit: "1", countrycodes: "de", "accept-language": "de" });
    p.set(/^\d{5}$/.test(q) ? "postalcode" : "q", q);
    const j = await getJSON(GEO + "?" + p);
    if (my !== run) return;
    if (!j.length) return say(`„${q}“ wurde nicht gefunden. Prüfe die Schreibweise.`, true);
    st.place = { lat: +(+j[0].lat).toFixed(4), lng: +(+j[0].lon).toFixed(4), name: q }; save(); refresh();
  } catch (e) { if (my === run) say(e.message, true); }
};
$("geo").onclick = () => {
  if (!st.key) return openSettings();
  if (!navigator.geolocation) return say("Dieser Browser kennt keinen Standort. Gib stattdessen einen Ort ein.", true);
  const my = ++run; say("Standort wird bestimmt …");
  navigator.geolocation.getCurrentPosition(p => {
    if (my !== run) return;
    st.place = { lat: +p.coords.latitude.toFixed(4), lng: +p.coords.longitude.toFixed(4), name: "Mein Standort" }; save(); refresh();
  }, e => { if (my === run) say(e.code === 1 ? "Der Standort ist nicht freigegeben. Erlaube ihn im Browser oder gib einen Ort ein." : "Der Standort ließ sich nicht bestimmen. Gib stattdessen einen Ort ein.", true); }, { timeout: 15000, maximumAge: 60000 });
};
document.querySelectorAll("[data-fuel]").forEach(b => b.onclick = () => { st.fuel = b.dataset.fuel; save(); render(); });
$("rad").onchange = e => { st.rad = e.target.value; save(); render(); };
$("sort").onchange = e => { st.sort = e.target.value; save(); render(); };
$("onlyopen").onchange = e => { st.onlyopen = e.target.checked; save(); render(); };
$("onlyfav").onchange = render;
$("reload").onclick = () => refresh(true);
$("list").onclick = e => {
  const id = e.target.dataset.fav; if (!id) return;
  st.favs = st.favs.includes(id) ? st.favs.filter(f => f !== id) : [...st.favs, id]; save(); render();
  [...document.querySelectorAll("[data-fav]")].find(b => b.dataset.fav === id)?.focus();
};
function openSettings() { $("key").value = st.key; $("litres").value = st.litres; $("cons").value = st.cons; $("keyerr").hidden = true; $("set").showModal(); }
$("open-set").onclick = openSettings;
$("cancel").onclick = () => $("set").close();
$("setform").onsubmit = e => {
  const k = $("key").value.trim();
  if (k && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(k)) { e.preventDefault(); $("keyerr").hidden = false; $("key").focus(); return; }
  const neu = k !== st.key;
  if (neu) { st.last = 0; try { localStorage.removeItem("tankpreise-daten"); } catch {} }
  st.key = k; st.litres = +$("litres").value; st.cons = +$("cons").value; save();
  neu ? refresh() : render();
};
$("rad").value = st.rad; $("sort").value = st.sort; $("onlyopen").checked = st.onlyopen; if (st.place && st.place.name !== "Mein Standort") $("q").value = st.place.name;
refresh();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
