import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, collection, onSnapshot, query, where, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { firebaseConfig, DRIVER_NAME } from "./config.js";
import { PLACES, PRICE_CENTS, SQUEEZE_OVER, MAX_PEOPLE, MAP_CENTER, SERVICE_RADIUS_M, MIN_TRIP_M } from "./places.js";
import { openTimes, checkTime, fmtTime, money, cleanPhone, BLOCK_MS } from "./logic.js";

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => el.classList.toggle("hidden", !on);

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// Riders get a throwaway anonymous login so the database can tell real visitors from bots.
const signedIn = signInAnonymously(auth);

$("driverLine").textContent = `Rides around campus with ${DRIVER_NAME} – ${money(PRICE_CENTS)} per person.`;

const bookingId = new URLSearchParams(location.search).get("b");
if (bookingId) statusPage(bookingId); else bookingPage();

// ---------------------------------------------------------------------------
// Booking form
// ---------------------------------------------------------------------------
function bookingPage() {
  let settings = null;   // { open, startMs, endMs }
  let slots = [];        // [{ startMs, status }]
  let slotsUnsub = null;
  let people = 1;

  const pickup = placePicker($("pickupCard"), "pickup", true);
  const dropoff = placePicker($("dropoffCard"), "dropoff", false);

  onSnapshot(doc(db, "settings", "tonight"), (snap) => {
    settings = snap.exists() ? snap.data() : null;
    show($("loading"), false);
    const open = !!(settings && settings.open && Date.now() < settings.endMs);
    show($("closed"), !open);
    show($("form"), open);
    if (!open) return;
    $("hours").textContent = `(tonight, ${fmtTime(settings.startMs)} – ${fmtTime(settings.endMs - BLOCK_MS)})`;
    if (slotsUnsub) slotsUnsub();
    slotsUnsub = onSnapshot(
      query(collection(db, "slots"), where("startMs", ">=", settings.startMs)),
      (s) => { slots = s.docs.map((d) => d.data()); renderTimes(); },
      (err) => {
        console.error("Couldn't load booked times:", err);
        $("timeGrid").innerHTML = `<p class="none">Couldn't load open times. Refresh the page to try again.</p>`;
      },
    );
    renderTimes(); // show times right away; booked ones drop out when they load
    pickup.resize(); dropoff.resize();
  }, () => {
    show($("loading"), false);
    show($("closed"));
  });

  // People stepper
  const renderPeople = () => {
    $("people").textContent = people;
    $("total").textContent = money(people * PRICE_CENTS);
    const sq = $("squeeze");
    show(sq, people > SQUEEZE_OVER);
    sq.textContent = `More than ${SQUEEZE_OVER} people is a tight squeeze. ${DRIVER_NAME} will text you to work out how to get everyone there.`;
  };
  $("minus").onclick = () => { people = Math.max(1, people - 1); renderPeople(); };
  $("plus").onclick = () => { people = Math.min(MAX_PEOPLE, people + 1); renderPeople(); };
  renderPeople();

  // Time: a grid of open pickup times, grouped by hour.
  let picked = null; // epoch ms of the chosen time
  function pickedMs() { return picked; }
  function checkTimeField() {
    if (picked == null) return "Pick a pickup time.";
    const err = checkTime(picked, settings, slots);
    if (err) { picked = null; return "That time was just taken. Pick another one."; }
    return null;
  }
  function renderTimes() {
    const grid = $("timeGrid");
    const times = openTimes(settings, slots);
    // If someone else just booked the time this rider picked, let them know.
    if (picked != null && !times.includes(picked)) {
      picked = null;
      $("timeMsg").textContent = "Sorry – the time you picked was just booked. Pick another one.";
      show($("timeMsg"));
    }
    grid.innerHTML = "";
    if (times.length === 0) {
      grid.innerHTML = `<p class="none">No open times left tonight.</p>`;
      return;
    }
    let box = null, lastHour = null;
    for (const t of times) {
      const hour = new Date(t).getHours();
      if (hour !== lastHour) {
        const h = document.createElement("div");
        h.className = "hour";
        h.textContent = new Date(t).toLocaleTimeString("en-US", { hour: "numeric" });
        box = document.createElement("div");
        box.className = "times";
        grid.append(h, box);
        lastHour = hour;
      }
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = fmtTime(t).replace(/ (AM|PM)$/, "");
      b.setAttribute("aria-label", fmtTime(t));
      if (t === picked) b.classList.add("picked");
      b.onclick = () => { picked = t; show($("timeMsg"), false); renderTimes(); };
      box.appendChild(b);
    }
  }
  // Drop times that have passed while the page is open.
  setInterval(renderTimes, 60 * 1000);

  // Phone: format as (724) 555-1234 while typing, max 10 digits.
  const phoneEl = $("phone");
  phoneEl.placeholder = "(724) 555-1234";
  phoneEl.addEventListener("input", () => {
    // US area codes never start with 1, so a leading 1 is the country code – drop it.
    const d = phoneEl.value.replace(/\D/g, "").replace(/^1/, "").slice(0, 10);
    phoneEl.value =
      d.length > 6 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` :
      d.length > 3 ? `(${d.slice(0, 3)}) ${d.slice(3)}` :
      d.length > 0 ? `(${d}` : "";
  });

  // Submit
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("name").value.trim();
    const phone = cleanPhone($("phone").value);
    const timeErr = checkTimeField();
    const p = pickup.value();
    const d = dropoff.value();
    const err =
      !name ? "Enter your name." :
      !phone ? "Enter a 10-digit phone number." :
      timeErr ? timeErr :
      typeof p === "string" ? `Pickup: ${p}` :
      typeof d === "string" ? `Dropoff: ${d}` :
      sameSpot(p, d);
    $("formMsg").textContent = err || "";
    show($("formMsg"), !!err);
    if (err) return;

    $("submit").disabled = true;
    $("submit").textContent = "Sending…";
    try {
      await signedIn;
      const startMs = pickedMs();
      const id = doc(collection(db, "bookings")).id;
      const batch = writeBatch(db);
      batch.set(doc(db, "bookings", id), {
        name, phone, people, startMs,
        pickup: p, dropoff: d,
        needs: $("needs").value.trim().slice(0, 300),
        priceCents: people * PRICE_CENTS,
        status: "pending",
        uid: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      });
      // Public copy with no personal info: lets other riders see the time is taken,
      // and lets this rider's status page update live.
      batch.set(doc(db, "slots", id), {
        startMs, people, status: "pending", createdAt: serverTimestamp(),
      });
      await batch.commit();
      try {
        localStorage.setItem("ride-" + id, JSON.stringify({ name, people, startMs, pickup: p.label, dropoff: d.label }));
      } catch (_) { /* private browsing – the status page still works */ }
      location.href = "?b=" + encodeURIComponent(id);
    } catch (ex) {
      console.error(ex);
      $("formMsg").textContent = "Couldn't send the request. Check your connection and try again.";
      show($("formMsg"));
      $("submit").disabled = false;
      $("submit").textContent = "Request ride";
    }
  });
}

/** Refuses rides that start and end at the same place. Returns a message or null. */
function sameSpot(p, d) {
  if (p.label !== "Dropped pin" && p.label === d.label) {
    return "Pickup and dropoff can't be the same place.";
  }
  const usesPin = p.label === "Dropped pin" || d.label === "Dropped pin";
  if (usesPin && L.latLng(p.lat, p.lng).distanceTo(L.latLng(d.lat, d.lng)) < MIN_TRIP_M) {
    return "Pickup and dropoff are too close together. Check your pin.";
  }
  return null;
}

/** A dropdown of preset spots plus "Drop a pin", with a unit box when the spot needs one. */
function placePicker(card, key, offerMyLocation) {
  const select = document.createElement("select");
  select.id = key + "-select";
  select.innerHTML =
    `<option value="">Choose a spot…</option>` +
    PLACES.map((p, i) => `<option value="${i}">${p.name}</option>`).join("") +
    `<option value="pin">📍 Drop a pin on the map</option>`;
  card.appendChild(select);

  const unitLabel = document.createElement("label");
  const unit = document.createElement("input");
  unit.maxLength = 30;
  unitLabel.htmlFor = unit.id = key + "-unit";
  card.append(unitLabel, unit);

  const note = document.createElement("input");
  note.placeholder = offerMyLocation ? "Anything to help find you (optional)" : "Notes (optional)";
  note.maxLength = 80;
  card.appendChild(note);

  const locBtn = document.createElement("button");
  locBtn.type = "button";
  locBtn.className = "small-btn";
  locBtn.textContent = "Use my location";
  card.appendChild(locBtn);

  const mapDiv = document.createElement("div");
  mapDiv.className = "map";
  card.appendChild(mapDiv);
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Tap the map to move the pin.";
  card.appendChild(hint);

  let map = null;
  let marker = null;
  let pin = null; // [lat, lng]

  const inArea = (ll) => L.latLng(ll).distanceTo(L.latLng(MAP_CENTER)) <= SERVICE_RADIUS_M;

  function ensureMap() {
    if (map) return;
    // Keep the map to the 5-mile service area (a little padding so the edge is visible).
    const area = L.latLng(MAP_CENTER).toBounds(SERVICE_RADIUS_M * 2).pad(0.1);
    map = L.map(mapDiv, { maxBounds: area, maxBoundsViscosity: 1.0, minZoom: 11 }).setView(MAP_CENTER, 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "© OpenStreetMap",
    }).addTo(map);
    L.circle(MAP_CENTER, {
      radius: SERVICE_RADIUS_M, color: "#3d8bfd", weight: 2, fill: false, dashArray: "6 6",
    }).addTo(map);
    map.on("click", (e) => setPin([e.latlng.lat, e.latlng.lng]));
  }
  function setPin(ll) {
    if (!inArea(ll)) {
      hint.textContent = "That's outside the area I drive (5 miles around Slippery Rock). Pick a spot inside the circle.";
      hint.style.color = "var(--bad)";
      return;
    }
    hint.textContent = "Tap the map to move the pin.";
    hint.style.color = "";
    pin = ll;
    if (marker) marker.setLatLng(ll); else marker = L.marker(ll).addTo(map);
  }

  function render() {
    const v = select.value;
    const place = v !== "" && v !== "pin" ? PLACES[Number(v)] : null;
    const isPin = v === "pin";
    show(unitLabel, !!(place && place.unit));
    show(unit, !!(place && place.unit));
    if (place && place.unit) unitLabel.textContent = `${place.unit} at ${place.name}`;
    show(note, v !== "");
    show(locBtn, isPin && offerMyLocation && "geolocation" in navigator);
    mapDiv.classList.toggle("show", isPin);
    show(hint, isPin);
    if (isPin) {
      ensureMap();
      setTimeout(() => map.invalidateSize(), 50);
    }
  }
  select.addEventListener("change", render);
  locBtn.addEventListener("click", () => {
    locBtn.textContent = "Finding you…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        ensureMap();
        const ll = [pos.coords.latitude, pos.coords.longitude];
        locBtn.textContent = "Use my location";
        setPin(ll);
        if (inArea(ll)) map.setView(ll, 17);
      },
      () => { locBtn.textContent = "Couldn't get your location – tap the map instead"; },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
  render();

  return {
    resize() { if (map) map.invalidateSize(); },
    /** The chosen place, or a string saying what's missing. */
    value() {
      const v = select.value;
      const extra = note.value.trim();
      if (v === "") return "choose a spot or drop a pin.";
      if (v === "pin") {
        if (!pin) return "tap the map to drop your pin.";
        if (!inArea(pin)) return "that pin is outside the 5-mile area.";
        return { label: "Dropped pin", detail: extra, lat: pin[0], lng: pin[1] };
      }
      const place = PLACES[Number(v)];
      const u = unit.value.trim();
      if (place.unit && !u) return `enter your ${place.unit.toLowerCase()}.`;
      const detail = [place.unit && u ? `${place.unit.replace(" number", "")} ${u}` : "", extra]
        .filter(Boolean).join(" – ");
      return { label: place.name, detail, lat: place.lat, lng: place.lng };
    },
  };
}

// ---------------------------------------------------------------------------
// Status page
// ---------------------------------------------------------------------------
function statusPage(id) {
  show($("loading"), false);
  show($("statusView"));
  $("driverLine").textContent = "Keep this page open – it updates on its own.";

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("ride-" + id) || "null"); } catch (_) {}
  if (saved) {
    const box = $("statusDetails");
    box.innerHTML = "";
    const lines = [
      `<b>${escapeHtml(saved.name)}</b> · ${saved.people} ${saved.people === 1 ? "person" : "people"}`,
      `${escapeHtml(saved.pickup)} → ${escapeHtml(saved.dropoff)}`,
      `Total: ${money(saved.people * PRICE_CENTS)}`,
    ];
    box.innerHTML = lines.map((l) => `<div>${l}</div>`).join("");
    show(box);
  }

  onSnapshot(doc(db, "slots", id), (snap) => {
    if (!snap.exists()) {
      $("statusBig").textContent = "Not found";
      $("statusText").textContent = "This ride request doesn't exist anymore.";
      return;
    }
    const s = snap.data();
    const t = fmtTime(s.startMs);
    const big = $("statusBig");
    if (s.status === "accepted") {
      big.textContent = "Confirmed ✅";
      big.style.color = "var(--ok)";
      $("statusText").textContent = `${DRIVER_NAME} will pick you up at ${t}.`;
    } else if (s.status === "declined") {
      big.textContent = "Can't make it ❌";
      big.style.color = "var(--bad)";
      $("statusText").textContent = `${DRIVER_NAME} can't do the ${t} pickup. Try booking a different time.`;
    } else {
      big.textContent = "Waiting ⏳";
      big.style.color = "var(--warn)";
      $("statusText").textContent = `Request sent for ${t}. ${DRIVER_NAME} will accept it here and text you.`;
    }
  }, () => {
    $("statusBig").textContent = "Couldn't load";
    $("statusText").textContent = "Check your connection and refresh.";
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
