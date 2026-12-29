"use strict";
const API = "https://creativecommons.tankerkoenig.de/json/list.php";
const GEO = "https://nominatim.openstreetmap.org/search";
const UMWEG = 1.3; // Tankerkönig liefert Luftlinie; die Straße ist im Schnitt etwa 30 % länger
const $ = id => document.getElementById(id);
const DEMOKEY = "00000000-0000-0000-0000-000000000002"; // öffentlicher Testschlüssel, liefert keine echten Preise
const FUEL = { e5: "Super E5", e10: "Super E10", diesel: "Diesel" };
const st = Object.assign({ key: "", fuel: "e5", rad: "5", sort: "price", onlyopen: true, litres: 40, cons: 7, favs: [], place: null }, load());
const PAUSE = 60000, FRISCH = 300000; // Tankerkönig erlaubt eine Anfrage pro Minute
let stations = [], fetched = null, demo = false, run = 0, timer = 0;
let map = null, layer = null, tags = {}, order = [], view = "", picked = null, hint = "";
const HIER = "Mein Standort", isGeo = () => st.place?.name === HIER;

function load() { try { return JSON.parse(localStorage.getItem("tankpreise")) || {}; } catch { return {}; } }
function save() { try { localStorage.setItem("tankpreise", JSON.stringify(st)); } catch {} }
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const num = (n, d) => n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const euro = n => num(n, 2) + " €";
function price(p) { // 1.659 -> 1,65 mit hochgestellter 9
  const t = num(p, 3);
  return `<span class="p"><span aria-hidden="true">${t.slice(0, -1)}<sup>${t.slice(-1)}</sup></span><span style="position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden">${t} Euro</span></span>`;
}
const icon = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
// Preisstufe gegenüber dem günstigsten: bis 3 ct günstig, über 8 ct teuer
const stufe = (s, best) => { const d = best ? s.p - best.p : 0; return !s.isOpen ? "" : d < 0.0305 ? "low" : d > 0.0805 ? "high" : ""; };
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
function km(a, b) { // Luftlinie
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
async function refresh(force) {
  const my = ++run; clearTimeout(timer); $("reload").disabled = false;
  if (!st.key) { demo = true; stations = demoStations(); fetched = null; say(""); return render(); }
  demo = false;
  if (!st.place) { stations = []; fetched = null; say("Gib eine Postleitzahl oder einen Ort ein oder verwende deinen Standort."); return render(); }
  const c = cached(), alt = Date.now() - (c.time || 0), weg = c.ort ? km(c.ort, st.place) : Infinity;
  // Unterwegs: junge Preise weiterverwenden, solange sie den gewählten Umkreis noch abdecken
  const deckt = weg <= 0.5 || (weg <= 5 && weg + +st.rad <= 25);
  if (deckt && c.stations && alt >= 0 && alt < (force === true ? PAUSE : FRISCH)) {
    stations = weg ? c.stations.map(s => ({ ...s, dist: km(st.place, s) })) : c.stations; fetched = new Date(c.time); render();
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
    try { localStorage.setItem("tankpreise-daten", JSON.stringify({ ort: { lat: +q.get("lat"), lng: +q.get("lng") }, time: +fetched, stations })); } catch {}
  } catch (e) {
    if (my !== run) return;
    stations = []; fetched = null; say(e.message, true); // nie alte Preise unter einem neuen Ort zeigen
  } finally { if (my === run) $("reload").disabled = false; }
  render();
}

function render() {
  document.querySelectorAll("[data-fuel]").forEach(b => b.setAttribute("aria-pressed", b.dataset.fuel === st.fuel));
  const unecht = demo || st.key.toLowerCase() === DEMOKEY;
  $("demo").hidden = !unecht;
  $("demotext").textContent = demo ? "Beispieldaten: alles erfunden" : "Demo-Schlüssel: Preise nicht echt";
  // Tankstellen mit Preis für eine Sorte, nach Umkreis und Filtern
  const passend = f => stations.map(s => ({ ...s, p: s[f] })).filter(s => typeof s.p === "number" && s.p > 0 && s.dist <= +st.rad && (!st.onlyopen || s.isOpen) && (!$("onlyfav").checked || st.favs.includes(s.id)));
  const billigste = l => l.filter(s => s.isOpen).reduce((a, b) => !a || b.p < a.p || (b.p === a.p && b.dist < a.dist) ? b : a, null);
  document.querySelectorAll("[data-fuel]").forEach(b => {
    const s = billigste(passend(b.dataset.fuel));
    b.querySelector(".fp").innerHTML = s ? price(s.p) : `<span class="p">–</span>`;
    b.querySelector(".fs").textContent = s ? `${unecht ? "Nicht echt: " : ""}${s.brand || s.name}, ${num(s.dist, 1)} km` : "";
  });
  const shown = passend(st.fuel);
  const by = { price: s => s.p, dist: s => s.dist, total }[st.sort];
  shown.sort((a, b) => by(a) - by(b) || a.dist - b.dist);
  const best = billigste(shown);
  $("reload").hidden = demo || !st.place;
  $("where").textContent = demo ? "Musterort" : !st.place ? "Ort wählen" : hint && isGeo() ? "Letzter Standort" : st.place.name;
  $("when").textContent = (hint ? hint + " " : `${st.rad} km Umkreis`) + (fetched ? (hint ? "" : ", ") + "Stand " + fetched.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr" : "");
  $("list").hidden = !shown.length;
  $("legend").hidden = !shown.length;
  $("list").innerHTML = shown.map(s => {
    const diff = best ? Math.round((s.p - best.p) * 1000) / 10 : 0, fav = st.favs.includes(s.id), name = esc(s.brand || s.name);
    const ziel = demo ? "" : `<button class="icon" type="button" data-map="${esc(s.id)}" aria-label="${name} auf der Karte zeigen">${icon("map")}</button>`;
    const route = demo ? "" : `<a class="btn route" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.lat + "," + s.lng)}" aria-label="Route zu ${name}">${icon("navigation")}Route</a>`;
    return `<li data-id="${esc(s.id)}" class="${s.isOpen ? "" : "closed"}${s.id === picked ? " on" : ""}"><h3>${name}</h3><div class="r ${stufe(s, best)}">${price(s.p)}</div>
<p class="soft addr">${esc(s.street)} ${esc(s.houseNumber)}, ${esc(s.place)}</p><p class="soft r">${!s.isOpen ? "geschlossen" : diff > 0 ? "+" + num(diff, diff % 1 ? 1 : 0) + " ct" : "Bestpreis"}</p>
<div class="row"><p class="sum">${num(s.dist, 1)} km, ${euro(st.sort === "total" ? total(s) : cost(s))}</p><div class="acts">${ziel}<button class="icon" type="button" data-fav="${esc(s.id)}" aria-pressed="${fav}" aria-label="${name} merken">${icon("bookmark")}</button>${route}</div></div></li>`;
  }).join("");
  drawMap(shown, best);
  if ((demo || fetched) && !shown.length) say(!stations.some(s => s.dist <= +st.rad) ? "Keine Tankstelle in diesem Umkreis. Wähle einen größeren Umkreis." : `Keine passende Tankstelle für ${FUEL[st.fuel]}. Ändere die Filter oder den Umkreis.`);
  else if (demo || fetched) say("");
  $("calc").textContent = st.sort === "total"
    ? `Euro-Beträge: ${num(st.litres, 0)} Liter plus Hin- und Rückweg bei ${num(st.cons, 1)} l/100 km. Die Strecke ist geschätzt (Luftlinie plus 30 %).`
    : `Euro-Beträge: Kosten für ${num(st.litres, 0)} Liter.`;
}

function drawMap(shown, best) {
  const on = !demo && !!fetched && typeof L !== "undefined";
  $("map").hidden = !on; if (!on) return;
  if (!map) {
    map = L.map("map", { preferCanvas: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on("zoomend", declutter);
  }
  map.invalidateSize();
  const cheap = [...shown].sort((a, b) => a.p - b.p || a.dist - b.dist).slice(0, 20), ids = new Set(cheap.map(s => s.id));
  const me = [st.place.lat, st.place.lng], neu = [me, st.rad, st.fuel, +fetched].join();
  // Ausschnitt vor dem Zeichnen setzen, danach nur bei neuem Ort, Umkreis oder neuer Sorte
  if (neu !== view) { view = neu; map.fitBounds(L.latLngBounds([me, ...cheap.map(s => [s.lat, s.lng])]).pad(0.12), { maxZoom: 15, animate: false }); }
  layer.clearLayers(); tags = {}; order = cheap.map(s => s.id);
  for (const s of shown) if (!ids.has(s.id)) tags[s.id] = L.circleMarker([s.lat, s.lng], { radius: 6, weight: 2, color: "#fff", fillColor: "#55616c", fillOpacity: 1 }).on("click", () => pick(s.id, "list")).addTo(layer);
  L.circleMarker(me, { radius: 9, weight: 3, color: "#fff", fillColor: "#d3302f", fillOpacity: 1, interactive: false }).addTo(layer);
  for (const s of cheap) {
    const top = best && s.id === best.id, t = num(s.p, 3);
    tags[s.id] = L.marker([s.lat, s.lng], { title: `${s.brand || s.name}, ${t} Euro`, zIndexOffset: top ? 2000 : Math.round((3 - s.p) * 1000), icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<span class="tag ${top ? "top" : stufe(s, best)}${s.id === picked ? " on" : ""}">${t}</span>` }) }).on("click", () => pick(s.id, "list")).addTo(layer);
  }
  declutter();
}
// Überlappen sich Schilder, behält das ausgewählte und dann das günstigere seinen Preis, das andere wird ein Punkt
function declutter() {
  const frei = [];
  for (const id of [...order].sort((a, b) => (b === picked) - (a === picked))) {
    const p = map.latLngToContainerPoint(tags[id].getLatLng()), eng = frei.some(q => Math.abs(q.x - p.x) < 54 && Math.abs(q.y - p.y) < 30);
    if (!eng) frei.push(p);
    tags[id].getElement()?.querySelector(".tag").classList.toggle("mini", eng);
  }
}
function pick(id, ziel) {
  picked = id;
  document.querySelectorAll("#list li").forEach(li => li.classList.toggle("on", li.dataset.id === id));
  document.querySelectorAll(".tag.on").forEach(t => t.classList.remove("on"));
  const m = tags[id]; m?.getElement?.()?.querySelector?.(".tag")?.classList.add("on");
  declutter();
  const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  if (ziel === "list") return [...document.querySelectorAll("#list li")].find(li => li.dataset.id === id)?.scrollIntoView({ behavior, block: "start" });
  if (m) { map.setView(m.getLatLng(), Math.max(map.getZoom(), 14), { animate: false }); $("map").scrollIntoView({ behavior, block: "center" }); }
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
    st.place = { lat: +(+j[0].lat).toFixed(4), lng: +(+j[0].lon).toFixed(4), name: q }; hint = ""; save(); $("filter").open = false; refresh();
  } catch (e) { if (my === run) say(e.message, true); }
};
function locate(force) {
  if (!st.key) return refresh();
  const fail = (text, kurz) => {
    if (!st.place) { say(text, true); $("filter").open = true; return; }
    hint = kurz; refresh(force);
  };
  if (!navigator.geolocation) return fail("Dieser Browser kennt keinen Standort. Gib stattdessen einen Ort ein.", "Dieser Browser kennt keinen Standort.");
  const my = ++run; clearTimeout(timer); $("reload").disabled = false; say("Standort wird bestimmt …");
  navigator.geolocation.getCurrentPosition(p => {
    if (my !== run) return;
    st.place = { lat: +p.coords.latitude.toFixed(4), lng: +p.coords.longitude.toFixed(4), name: HIER }; hint = ""; save(); $("filter").open = false; refresh(force);
  }, e => { if (my === run) fail(e.code === 1 ? "Der Standort ist nicht freigegeben. Erlaube ihn im Browser oder gib einen Ort ein." : "Der Standort ließ sich nicht bestimmen. Gib stattdessen einen Ort ein.", e.code === 1 ? "Standort nicht freigegeben." : "Standort nicht gefunden."); }, { timeout: 15000, maximumAge: force ? 0 : 15000 });
}
$("geo").onclick = () => st.key ? locate() : openSettings();
// Aus dem Hintergrund zurück: Standort und Preise erneuern, wenn sie älter als fünf Minuten sind
document.addEventListener("visibilitychange", () => { if (!document.hidden && fetched && isGeo() && Date.now() - fetched > FRISCH) locate(); });
document.querySelectorAll("[data-fuel]").forEach(b => b.onclick = () => { st.fuel = b.dataset.fuel; save(); render(); });
$("rad").onchange = e => { st.rad = e.target.value; save(); refresh(); };
$("sort").onchange = e => { st.sort = e.target.value; save(); render(); };
$("onlyopen").onchange = e => { st.onlyopen = e.target.checked; save(); render(); };
$("onlyfav").onchange = render;
$("reload").onclick = () => isGeo() ? locate(true) : refresh(true);
$("list").onclick = e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.map) return pick(b.dataset.map, "map");
  const id = b.dataset.fav; if (!id) return;
  st.favs = st.favs.includes(id) ? st.favs.filter(f => f !== id) : [...st.favs, id]; save(); render();
  [...document.querySelectorAll("[data-fav]")].find(b => b.dataset.fav === id)?.focus();
};
function openSettings() { $("key").value = st.key; $("litres").value = st.litres; $("cons").value = st.cons; $("keyerr").hidden = true; $("set").showModal(); }
$("open-set").onclick = $("demoset").onclick = openSettings;
$("cancel").onclick = () => $("set").close();
$("setform").onsubmit = e => {
  const k = $("key").value.trim();
  if (k && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(k)) { e.preventDefault(); $("keyerr").hidden = false; $("key").focus(); return; }
  const neu = k !== st.key;
  if (neu) { st.last = 0; try { localStorage.removeItem("tankpreise-daten"); } catch {} }
  st.key = k; st.litres = +$("litres").value; st.cons = +$("cons").value; save();
  neu ? locate() : render();
};
$("rad").value = st.rad; $("sort").value = st.sort; $("onlyopen").checked = st.onlyopen; if (st.place && !isGeo()) $("q").value = st.place.name;
$("version").textContent = `Version ${VERSION} vom ${STAND}`;
locate();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
