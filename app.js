(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };
  var COLORS = { green: "#2fbf71", yellow: "#f2b705", red: "#e5484d", gray: "#7d8b99", trip: "#5aa9ff", live: "#8b5cf6" };
  var EMOJI = { green: "✅", yellow: "🟡", red: "🚨", gray: "🌫️", trip: "🧭" };
  var DATA = null, map, layer, current = "near", items = [], idx = 0, ver = "";

  function views() {
    var v = [{ key: "near", name: "Near home", level: DATA.near.level }];
    DATA.routes.forEach(function (r) { v.push({ key: r.key, name: r.name, level: r.level }); });
    v.push({ key: "trip", name: "Plan a trip", level: "trip" });
    return v;
  }
  function getView(key) {
    if (key === "trip") return tripView();
    if (key === "near") {
      var nl = DATA.near.cams.filter(function (c) { return c.live; }).length;
      var via = nl ? nl + " live cameras in and around San Angelo, plus the checked cameras on the Concho Valley highways and in Midland-Odessa" : "The 16 cameras around San Angelo, the Concho Valley highways and Midland-Odessa";
      return { key: "near", name: "Near home", verdict: DATA.near.verdict, level: DATA.near.level, cams: DATA.near.cams, gaps: [], line: null, via: via,
        gap_note: nl ? "Purple pins are live video only, with no AI read. Tap one and it starts playing." : "" };
    }
    return DATA.routes.filter(function (r) { return r.key === key; })[0];
  }
  function imgUrl(c) { return c.img ? "img/" + c.img + "?v=" + ver : ""; }

  function renderTabs() {
    var h = "";
    views().forEach(function (v) {
      h += '<button class="tab" role="tab" data-key="' + v.key + '" aria-selected="' + (v.key === current) + '"><i class="dot ' + v.level + '"></i>' + esc(v.name) + "</button>";
    });
    $("tabs").innerHTML = h;
    Array.prototype.forEach.call($("tabs").children, function (b) {
      b.onclick = function () { location.hash = b.getAttribute("data-key"); };
    });
  }

  function renderVerdict(v) {
    var title = v.verdict || "No report";
    if (v.key === "near") {
      var nAI = v.cams.filter(function (c) { return !c.live; }).length;
      title = v.level === "green" ? "All " + nAI + " checked nearby cameras look clear" : (v.level === "gray" ? "No pictures right now" : "Something to glance at near home");
    }
    if (v.key === "trip") title = v.verdict;
    var sub = v.key === "trip" ? (v.via || "") : v.key === "near" ? ((v.verdict ? v.verdict.split(" | ").join(" · ") : "") + (v.cams.some(function (c) { return c.live; }) ? " · " + v.via : "")) : ("Via " + v.via);
    $("verdict").className = "verdict " + v.level;
    $("verdict").innerHTML = '<div class="big">' + EMOJI[v.level] + '</div><div><b>' + esc(title) + "</b><span>" + esc(sub) + "</span></div>";
  }

  function pinIcon(n, status, extra) {
    return L.divIcon({ className: "", html: '<div class="pin ' + status + (extra || "") + '">' + n + "</div>", iconSize: [30, 30], iconAnchor: [15, 15] });
  }

  // Pins that land on top of each other (the downtown San Angelo cameras) fan out in a small ring with a thin line back home.
  var pinMarks = [], legs = null;
  function spreadPins() {
    if (!map || !pinMarks.length) return;
    if (legs) { legs.remove(); legs = null; }
    pinMarks.forEach(function (p) { p.m.setLatLng(p.pos); });
    if (current !== "near") return;
    var pts = pinMarks.map(function (p) { return map.latLngToLayerPoint(p.pos); });
    var used = {}, groups = [];
    for (var i = 0; i < pts.length; i++) {
      if (!pinMarks[i].live) used[i] = true;
      if (used[i]) continue;
      var g = [i]; used[i] = true;
      for (var k = 0; k < g.length; k++) {
        for (var j = 0; j < pts.length; j++) {
          if (!pinMarks[j].live || used[j]) continue;
          if (pts[g[k]].distanceTo(pts[j]) < 26) { used[j] = true; g.push(j); }
        }
      }
      if (g.length > 1) groups.push(g);
    }
    if (!groups.length) return;
    legs = L.layerGroup().addTo(layer);
    groups.forEach(function (g) {
      var cx = 0, cy = 0;
      g.forEach(function (i) { cx += pts[i].x; cy += pts[i].y; });
      cx /= g.length; cy /= g.length;
      var half = Math.ceil(g.length / 2);
      var rings = g.length > 9 ? [g.slice(0, half), g.slice(half)] : [g];
      rings.forEach(function (rg, ri) {
        var R = Math.max(24, (rg.length * 34) / (2 * Math.PI)) + (rings.length > 1 && ri === 1 ? 34 : 0);
        rg.forEach(function (i, k) {
          var a = -Math.PI / 2 + (2 * Math.PI * k) / rg.length + (ri ? Math.PI / rg.length : 0);
          var np = L.point(cx + R * Math.cos(a), cy + R * Math.sin(a));
          var ll = map.layerPointToLatLng(np);
          pinMarks[i].m.setLatLng(ll);
          L.polyline([map.layerPointToLatLng(L.point(cx, cy)), ll], { color: "#8b5cf6", weight: 1.5, opacity: 0.7 }).addTo(legs);
        });
      });
      L.circleMarker(map.layerPointToLatLng(L.point(cx, cy)), { radius: 3, color: "#8b5cf6", fillOpacity: 1, weight: 1 }).addTo(legs);
    });
  }

  function renderMap(v) {
    if (!map) {
      map = L.map("map", { scrollWheelZoom: false, tap: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      map.on("click", function () { map.scrollWheelZoom.disable(); });
      map.on("focus", function () { map.scrollWheelZoom.enable(); });
      map.on("zoomend", spreadPins);
    }
    if (layer) layer.remove();
    layer = L.layerGroup().addTo(map);
    var pts = [[DATA.home.lat, DATA.home.lon]];
    if (v.line) {
      L.polyline(v.line, { color: "#0b1620", weight: 8, opacity: 0.55 }).addTo(layer);
      L.polyline(v.line, { color: COLORS[v.level === "gray" ? "gray" : v.level] === COLORS.gray ? "#5aa9ff" : COLORS[v.level], weight: 5, opacity: 0.95 }).addTo(layer);
      v.line.forEach(function (p) { pts.push(p); });
    }
    L.marker([DATA.home.lat, DATA.home.lon], { icon: L.divIcon({ className: "", html: '<div class="pin home">🏠</div>', iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: 500 }).bindTooltip("San Angelo", { direction: "top", offset: [0, -14] }).addTo(layer);
    if (v.line && v.dest) {
      var last = v.line[v.line.length - 1];
      L.marker(last, { icon: L.divIcon({ className: "", html: '<div class="pin home">🏁</div>', iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: 400 }).bindTooltip(v.dest.name, { direction: "top", offset: [0, -14] }).addTo(layer);
    }
    pinMarks = [];
    items.forEach(function (c, i) {
      var pos = c.gap ? c.pos : [c.lat, c.lon];
      pts.push(pos);
      var m = L.marker(pos, { icon: pinIcon(c.n, c.status), zIndexOffset: c.gap ? 100 : 300 }).addTo(layer);
      m.bindTooltip(c.name, { direction: "top", offset: [0, -14] });
      m.on("click", function () { openBox(i); });
      pinMarks.push({ m: m, pos: pos, live: !!c.live });
    });
    map.invalidateSize();
    if (pts.length < 2) { map.setView(pts[0], 6); } else { map.fitBounds(L.latLngBounds(pts).pad(0.08)); }
    spreadPins();
  }

  function renderList() {
    var h = "";
    items.forEach(function (c, i) {
      var thumb = c.img ? '<img class="thumb" loading="lazy" src="' + imgUrl(c) + '" alt="">' : '<div class="nothumb">' + ((c.trip || c.live) ? ((c.dt || c.hls) ? "▶ Live video" : "No stream") : "No public picture") + "</div>";
      if (i === 0 && c.live) h += '<h3 class="listhd">📹 Live in and around San Angelo</h3>';
      if (!c.live && i > 0 && items[i - 1].live) h += '<h3 class="listhd">🛣️ Highways around the Concho Valley and Midland-Odessa</h3>';
      var sub = c.live ? ("Live video · " + (c.dist != null ? (c.dist < 1 ? "under a mile" : "about " + c.dist + " mi") + " from home · " : "") + "no AI read") : c.trip ? (c.dt ? "Live video" : "No live stream") + " · about mile " + c.miles + (c.off > 0.2 ? " · " + c.off + " mi off the road" : "") : c.gap ? "TxDOT " + esc(c.district) + " camera, about mile " + esc(c.miles) : esc(c.word) + (c.time ? " · " + esc(c.time) : "") + (c.miles != null ? " · about mile " + c.miles : "");
      h += '<button class="row" data-i="' + i + '"><span class="num"><span class="pin ' + c.status + '" style="position:static">' + c.n + '</span></span>' + thumb + '<span class="txt"><div class="nm">' + esc(c.name) + '</div><div class="sub">' + sub + "</div></span></button>";
    });
    if (!items.length) h = '<p class="gapnote">No cameras for this view.</p>';
    $("list").innerHTML = h;
    Array.prototype.forEach.call($("list").querySelectorAll(".row"), function (b) {
      b.onclick = function () { openBox(parseInt(b.getAttribute("data-i"), 10)); };
    });
  }


  // ---- Watch live (public DriveTexas HLS streams) ----
  var hls = null, liveList = null, liveListAt = 0, liveToken = 0;
  var LIST_URL = "https://dtx-e-cdn.maplarge.com/Api/ProcessDirect?request=" + encodeURIComponent(JSON.stringify({action:"table/query",query:{sqlselect:["name","httpsurl","active"],start:0,table:"appgeo/cameraPoint",take:10000}}));

  function getLiveList() {
    // stream links carry a token that lasts about 10 minutes, so fetch the public list fresh (reuse for 4 minutes)
    if (liveList && Date.now() - liveListAt < 240000) return Promise.resolve(liveList);
    return fetch(LIST_URL + "&_=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("list " + r.status); return r.json(); }).then(function (j) {
      var d = j.data.data, m = {};
      for (var i = 0; i < d.name.length; i++) m[d.name[i]] = d.httpsurl[i];
      liveList = m; liveListAt = Date.now();
      return m;
    });
  }

  function stopLive() {
    liveToken++;
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    var v = $("lb-video");
    try { v.pause(); } catch (e) {}
    v.removeAttribute("src"); try { v.load(); } catch (e) {}
    v.hidden = true;
    $("lb-live-msg").hidden = true;
  }

  function liveFailed(msg) {
    stopLive();
    var c = items[idx];
    if (c && c.img) $("lb-img").style.display = "block";
    var m = $("lb-live-msg");
    m.textContent = msg || (c && (c.trip || c.live) ? "Live video is not available for this camera right now." : "Live video is not available right now. Showing the latest picture instead.");
    m.hidden = false;
    var b = $("lb-live-btn"); if (b) { b.disabled = false; b.textContent = "▶ Watch live"; }
  }

  function startLive() {
    var c = items[idx];
    if (!c || !(c.dt || c.hls)) return;
    var my = ++liveToken;
    var btn = $("lb-live-btn"); if (btn) { btn.disabled = true; btn.textContent = "Starting live video..."; }
    var m = $("lb-live-msg"); m.hidden = true;
    (c.hls ? Promise.resolve({}) : getLiveList()).then(function (list) {
      if (my !== liveToken) return;
      var url = c.hls || list[c.dt];
      if (!url) throw new Error("no stream");
      var v = $("lb-video");
      v.hidden = false; v.muted = true; v.setAttribute("muted", "");
      $("lb-img").style.display = "none";
      var failTimer = setTimeout(function () { if (my === liveToken && v.readyState < 2) liveFailed(); }, 20000);
      v.onplaying = function () { clearTimeout(failTimer); if (btn) { btn.disabled = false; btn.textContent = "■ Stop live"; btn.setAttribute("data-playing", "1"); } };
      if (window.Hls && Hls.isSupported()) {
        if (hls) { try { hls.destroy(); } catch (e) {} }
        hls = new Hls({ liveSyncDurationCount: 3, manifestLoadingTimeOut: 12000, levelLoadingTimeOut: 12000 });
        hls.on(Hls.Events.ERROR, function (ev, data) {
          if (my !== liveToken) return;
          if (data && data.fatal) { clearTimeout(failTimer); liveFailed(); }
        });
        hls.loadSource(url);
        hls.attachMedia(v);
        hls.on(Hls.Events.MANIFEST_PARSED, function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); });
      } else if (v.canPlayType("application/vnd.apple.mpegurl")) {
        v.src = url;
        v.onerror = function () { if (my === liveToken) { clearTimeout(failTimer); liveFailed(); } };
        var p = v.play(); if (p && p.catch) p.catch(function () {});
      } else {
        clearTimeout(failTimer);
        liveFailed("This browser cannot play live video. Showing the latest picture instead.");
      }
    }).catch(function () { if (my === liveToken) liveFailed(); });
  }

  function grabFrame() {
    try {
      var v = $("lb-video");
      if (!v.videoWidth) return null;
      var cv = document.createElement("canvas"); cv.width = v.videoWidth; cv.height = v.videoHeight;
      cv.getContext("2d").drawImage(v, 0, 0);
      return cv.toDataURL("image/jpeg", 0.8);
    } catch (e) { return null; }
  }

  function toggleLive() {
    var btn = $("lb-live-btn");
    if (btn && btn.getAttribute("data-playing") === "1") {
      var frame = grabFrame();
      stopLive();
      var c = items[idx];
      if (c && c.img) $("lb-img").style.display = "block";
      else if (frame) { var im = $("lb-img"); im.src = frame; im.alt = "Last frame"; im.style.display = "block"; }
      btn.removeAttribute("data-playing"); btn.textContent = "▶ Watch live";
      return;
    }
    startLive();
  }

  function openBox(i) {
    stopLive();
    idx = (i + items.length) % items.length;
    var c = items[idx];
    var img = $("lb-img");
    if (c.img) { img.style.display = "block"; img.src = imgUrl(c); img.alt = c.name; } else { img.style.display = "none"; img.removeAttribute("src"); }
    var h = '<h2>' + c.n + ". " + esc(c.name) + "</h2>";
    if (c.gap) {
      h += '<span class="chip gray">No public picture</span><p class="meta">TxDOT lists this ' + esc(c.district) + ' camera, but it publishes no snapshot for it, so there is nothing to show or read.</p>';
    } else if (c.live) {
      h += '<span class="chip live">Live video</span><span class="meta"> ' + (c.dist != null ? (c.dist < 1 ? "under a mile" : "about " + c.dist + " mi") + " from home" : "") + "</span>";
      h += '<p class="tiny">Live camera with no AI read, so there is no note or traffic status for it.</p>';
      h += '<p class="live-row"><button class="live-btn" id="lb-live-btn">▶ Watch live</button> <span class="meta">' + esc(c.source || "Public live video") + ', muted</span></p>';
    } else if (c.trip) {
      h += '<span class="chip trip">' + (c.dt ? "Live video" : "No stream") + '</span><span class="meta">about mile ' + c.miles + " from San Angelo" + (c.off > 0.2 ? ", " + c.off + " mi off the road" : "") + "</span>";
      h += '<p class="tiny">Custom trips have no AI read, so there is no note or traffic status for this camera.</p>';
      if (c.dt) h += '<p class="live-row"><button class="live-btn" id="lb-live-btn">▶ Watch live</button> <span class="meta">Public live video from DriveTexas, muted</span></p>';
      else h += '<p class="meta">TxDOT does not publish a live stream for this camera.</p>';
    } else {
      h += '<span class="chip ' + c.status + '">' + esc(c.word) + '</span><span class="meta">Picture taken ' + esc(c.time) + "</span>";
      h += "<p>" + esc(c.note) + "</p>";
      var bits = [];
      if (c.vehicles != null) bits.push(c.vehicles + " vehicle" + (c.vehicles === 1 ? "" : "s") + " seen");
      if (c.weather) bits.push(c.weather);
      if (c.miles != null) bits.push("about mile " + c.miles + " from San Angelo");
      if (c.off_route > 8) bits.push("about " + Math.round(c.off_route) + " miles off the main route");
      if (bits.length) h += '<p class="meta">' + esc(bits.join(" · ")) + "</p>";
      if (c.second) { var sp = String(c.second).split(":"); h += '<p class="meta">Second opinion from ' + esc(sp[0]) + ": " + esc(sp[1] === "confirmed" ? "confirmed the first read" : sp[1] === "overturned" ? "saw no problem, so this shows its verdict" : "was unavailable") + "</p>"; }
      if (c.fun) h += '<p class="fun">👀 ' + esc(c.fun) + "</p>";
      if (c.dt) h += '<p class="live-row"><button class="live-btn" id="lb-live-btn">▶ Watch live</button> <span class="meta">Public live video from DriveTexas, muted</span></p>';
    }
    $("lb-body").innerHTML = h;
    var lb = $("lb-live-btn"); if (lb) lb.onclick = toggleLive;
    $("lightbox").hidden = false;
    document.body.style.overflow = "hidden";
    if ((c.trip && c.dt) || (c.live && (c.dt || c.hls))) startLive();
  }
  function closeBox() { stopLive(); $("lightbox").hidden = true; document.body.style.overflow = ""; }


  // ---- Plan a trip (all in the browser: geocode, route, public DriveTexas camera list) ----
  var QUICK = [
    { label: "Drury, Richardson", name: "Drury Plaza Hotel, Richardson", lat: 33.0010, lon: -96.7072 },
    { label: "American Airlines Center", name: "American Airlines Center, Dallas", lat: 32.7905, lon: -96.8103 },
    { label: "AT&T Center, San Antonio", name: "AT&T Center, San Antonio", lat: 29.4270, lon: -98.4375 },
    { label: "Toyota Center, Houston", name: "Toyota Center, Houston", lat: 29.7508, lon: -95.3621 },
    { label: "Austin", name: "Downtown Austin", lat: 30.2672, lon: -97.7431 },
    { label: "Lubbock", name: "Lubbock", lat: 33.5779, lon: -101.8552 }
  ];
  var CORRIDOR_MI = 1.0, THIN_MI = 0.7, THIN_OVER = 70;
  var trip = { phase: "idle", msg: "", dest: null, line: null, all: [], thin: true, miles: 0, mins: 0 };
  var camAllCache = null, camAllAt = 0, geoCache = {}, geoAbort = null, geoTimer = null, tripRun = 0;
  var CAM_ALL_URL = "https://dtx-e-cdn.maplarge.com/Api/ProcessDirect?request=" + encodeURIComponent(JSON.stringify({ action: "table/query", query: { sqlselect: ["name", "description", "XY", "httpsurl", "active", "problemstream"], start: 0, table: "appgeo/cameraPoint", take: 10000 } }));

  function pretty(d) {
    return String(d || "").replace(/\bIH ?(\d+)/g, "I-$1").replace(/\bUS ?(\d+)/g, "US-$1").replace(/\bSH ?(\d+)/g, "SH-$1").replace(/\bLP ?(\d+)/g, "Loop $1").replace(/\bFM ?(\d+)/g, "FM $1").replace(/ @ /g, " at ").replace(/\s+/g, " ").trim();
  }
  function thinned(all) {
    if (!trip.thin || all.length <= THIN_OVER) return all;
    var out = [], last = -99;
    all.forEach(function (c) { if (c.miles - last >= THIN_MI) { out.push(c); last = c.miles; } });
    return out;
  }
  function tripCams() {
    var v = thinned(trip.all).map(function (c, i) { c.n = i + 1; return c; });
    return v;
  }
  function tripView() {
    var v = { key: "trip", name: "Plan a trip", level: "trip", cams: [], gaps: [], line: null, dest: null,
      gap_note: "Custom trips have no AI read. Pins are public TxDOT cameras found along the route, with live video where TxDOT publishes a stream." };
    if (trip.phase === "idle") { v.verdict = "Plan a trip"; v.via = "Type a place in Texas or tap a quick spot. You get every public camera within about 1 mile of the drive from San Angelo."; }
    else if (trip.phase === "loading") { v.verdict = trip.msg || "Working..."; v.via = trip.dest ? trip.dest.name : ""; }
    else if (trip.phase === "error") { v.verdict = trip.msg; v.via = "Try again, or pick another spot."; v.level = "gray"; }
    else {
      v.cams = tripCams(); v.line = trip.line; v.dest = trip.dest;
      var n = trip.all.length;
      v.verdict = n ? n + " camera" + (n === 1 ? "" : "s") + " on the way to " + trip.dest.name : "No public cameras within 1 mile of this route";
      var hrs = Math.floor(trip.mins / 60), mm = Math.round(trip.mins % 60);
      v.via = "About " + Math.round(trip.miles) + " miles, " + (hrs ? hrs + " hr " : "") + mm + " min from San Angelo. Cameras within about 1 mile of the road.";
      if (!n) v.level = "gray";
    }
    return v;
  }

  function fetchT(url, ms, signal) {
    var ctl = new AbortController();
    var t = setTimeout(function () { ctl.abort(); }, ms);
    if (signal) signal.addEventListener("abort", function () { ctl.abort(); });
    return fetch(url, { signal: ctl.signal }).finally(function () { clearTimeout(t); });
  }

  function photonLabel(p) {
    var line1 = p.name || ((p.housenumber ? p.housenumber + " " : "") + (p.street || ""));
    var rest = [];
    if (p.name && p.street) rest.push((p.housenumber ? p.housenumber + " " : "") + p.street);
    if (p.city && p.city !== p.name) rest.push(p.city);
    else if (p.district && p.district !== p.name) rest.push(p.district);
    if (p.state) rest.push(p.state);
    return [line1].concat(rest).filter(Boolean).join(", ");
  }
  function geocode(q, signal) {
    if (geoCache[q]) return Promise.resolve(geoCache[q]);
    var photon = "https://photon.komoot.io/api/?limit=6&lang=en&lat=31.4638&lon=-100.437&q=" + encodeURIComponent(q);
    return fetchT(photon, 9000, signal).then(function (r) { if (!r.ok) throw new Error("photon " + r.status); return r.json(); }).then(function (j) {
      var res = (j.features || []).filter(function (f) { return (f.properties.countrycode || "") === "US"; }).map(function (f) {
        return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name: photonLabel(f.properties), tx: f.properties.state === "Texas" };
      });
      res.sort(function (a, b) { return (b.tx ? 1 : 0) - (a.tx ? 1 : 0); });
      if (!res.length) throw new Error("none");
      return res;
    }).catch(function (e) {
      if (e && e.name === "AbortError" && signal && signal.aborted) throw e;
      var nom = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=us&q=" + encodeURIComponent(q);
      return fetchT(nom, 9000, signal).then(function (r) { if (!r.ok) throw new Error("nominatim " + r.status); return r.json(); }).then(function (j) {
        var res = j.map(function (x) { return { lat: parseFloat(x.lat), lon: parseFloat(x.lon), name: x.display_name.split(",").slice(0, 3).join(",").trim(), tx: /Texas/.test(x.display_name) }; });
        res.sort(function (a, b) { return (b.tx ? 1 : 0) - (a.tx ? 1 : 0); });
        if (!res.length) throw new Error("none");
        return res;
      });
    }).then(function (res) { geoCache[q] = res; return res; });
  }

  function getCamAll() {
    if (camAllCache && Date.now() - camAllAt < 240000) return Promise.resolve(camAllCache);
    return fetchT(CAM_ALL_URL + "&_=" + Date.now(), 40000).then(function (r) { if (!r.ok) throw new Error("camlist " + r.status); return r.json(); }).then(function (j) {
      var d = j.data.data, out = [], m = {};
      for (var i = 0; i < d.name.length; i++) {
        var xy = /POINT \(([-\d.]+) ([-\d.]+)\)/.exec(d.XY[i] || "");
        if (!xy) continue;
        m[d.name[i]] = d.httpsurl[i];
        out.push({ id: d.name[i], desc: d.description[i], lon: parseFloat(xy[1]), lat: parseFloat(xy[2]), url: d.httpsurl[i], active: d.active[i], problem: d.problemstream[i] });
      }
      liveList = m; liveListAt = Date.now();
      camAllCache = out; camAllAt = Date.now();
      return out;
    });
  }

  function corridor(line, cams) {
    var rad = Math.PI / 180, n = line.length, cum = [0], i;
    var MI_LAT = 69.05;
    for (i = 1; i < n; i++) {
      var dy = (line[i][0] - line[i - 1][0]) * MI_LAT, dx = (line[i][1] - line[i - 1][1]) * 69.17 * Math.cos(line[i][0] * rad);
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    var pad = 0.03, minLat = 99, maxLat = -99, minLon = 999, maxLon = -999;
    line.forEach(function (p) { if (p[0] < minLat) minLat = p[0]; if (p[0] > maxLat) maxLat = p[0]; if (p[1] < minLon) minLon = p[1]; if (p[1] > maxLon) maxLon = p[1]; });
    var out = [];
    cams.forEach(function (c) {
      if (c.lat < minLat - pad || c.lat > maxLat + pad || c.lon < minLon - pad || c.lon > maxLon + pad) return;
      if (!c.active) return;
      var k = Math.cos(c.lat * rad) * 69.17, best = 1e9, bm = 0;
      for (var s = 0; s < n - 1; s++) {
        var a = line[s], b = line[s + 1];
        if (c.lat < Math.min(a[0], b[0]) - pad || c.lat > Math.max(a[0], b[0]) + pad || c.lon < Math.min(a[1], b[1]) - pad || c.lon > Math.max(a[1], b[1]) + pad) continue;
        var bx = (b[1] - a[1]) * k, by = (b[0] - a[0]) * MI_LAT, px = (c.lon - a[1]) * k, py = (c.lat - a[0]) * MI_LAT;
        var L2 = bx * bx + by * by || 1e-9, t = Math.max(0, Math.min(1, (px * bx + py * by) / L2));
        var ex = px - t * bx, ey = py - t * by, d = Math.sqrt(ex * ex + ey * ey);
        if (d < best) { best = d; bm = cum[s] + t * (cum[s + 1] - cum[s]); }
      }
      if (best <= CORRIDOR_MI) out.push({ trip: true, id: c.id, name: pretty(c.desc), lat: c.lat, lon: c.lon, miles: Math.round(bm), off: Math.round(best * 10) / 10, dt: c.url ? c.id : null, status: "trip", word: c.url ? "Live video" : "No stream", _m: bm });
    });
    out.sort(function (a, b) { return a._m - b._m; });
    return out;
  }

  function setTripStatus() {
    var el = $("trip-status"), h = "";
    if (trip.phase === "done" && trip.all.length) {
      var shown = tripCams().length;
      h = "Showing " + shown + " of " + trip.all.length + " cameras" + (shown < trip.all.length ? ", spread out. " : ". ");
      if (trip.all.length > THIN_OVER) h += '<button type="button" class="linkbtn" id="trip-all">' + (trip.thin ? "Show all " + trip.all.length : "Spread them out") + "</button>";
    }
    el.innerHTML = h;
    var b = $("trip-all");
    if (b) b.onclick = function () { trip.thin = !trip.thin; show("trip"); };
  }

  function showTrip(full) {
    if (full) show("trip"); else { renderVerdict(tripView()); }
    setTripStatus();
  }

  function planTrip(dest) {
    var my = ++tripRun;
    $("trip-sugg").hidden = true;
    $("trip-q").value = dest.name;
    trip = { phase: "loading", msg: "Finding the route to " + dest.name + "...", dest: dest, line: null, all: [], thin: true, miles: 0, mins: 0 };
    if (current !== "trip") { location.hash = "trip"; } else { showTrip(true); }
    var route = "https://router.project-osrm.org/route/v1/driving/" + DATA.home.lon + "," + DATA.home.lat + ";" + dest.lon + "," + dest.lat + "?overview=full&geometries=geojson";
    fetchT(route, 30000).then(function (r) { if (!r.ok) throw new Error("route"); return r.json(); }).then(function (j) {
      if (j.code !== "Ok" || !j.routes || !j.routes.length) throw new Error("noroute");
      return j.routes[0];
    }).catch(function () { throw { stage: "route" }; }).then(function (rt) {
      if (my !== tripRun) throw { stale: true };
      trip.msg = "Looking up TxDOT cameras along the way...";
      showTrip(false);
      var line = rt.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      return getCamAll().catch(function () { throw { stage: "cams" }; }).then(function (cams) {
        if (my !== tripRun) throw { stale: true };
        var all = corridor(line, cams);
        trip = { phase: "done", msg: "", dest: dest, line: line, all: all, thin: true, miles: rt.distance / 1609.34, mins: rt.duration / 60 };
        show("trip");
        setTripStatus();
      });
    }).catch(function (e) {
      if (e && e.stale) return;
      var msg = e && e.stage === "route" ? "The route service is busy or could not find a drive there. Try again in a moment."
        : e && e.stage === "cams" ? "Could not load the TxDOT camera list. Try again in a moment."
        : "Something went wrong. Try again in a moment.";
      trip = { phase: "error", msg: msg, dest: dest, line: null, all: [], thin: true, miles: 0, mins: 0 };
      showTrip(true);
    });
  }

  function renderSugg(list) {
    var ul = $("trip-sugg");
    if (!list || !list.length) { ul.hidden = true; ul.innerHTML = ""; return; }
    ul.innerHTML = list.map(function (r, i) { return '<li><button type="button" data-i="' + i + '">' + esc(r.name) + "</button></li>"; }).join("");
    ul.hidden = false;
    Array.prototype.forEach.call(ul.querySelectorAll("button"), function (b) {
      b.onclick = function () { planTrip(list[parseInt(b.getAttribute("data-i"), 10)]); };
    });
    ul._list = list; ul._q = $("trip-q").value.trim();
  }
  function lookup(q, andGo) {
    if (geoAbort) { try { geoAbort.abort(); } catch (e) {} }
    geoAbort = new AbortController();
    var ctl = geoAbort;
    $("trip-status").textContent = "Searching places...";
    return geocode(q, ctl.signal).then(function (res) {
      $("trip-status").textContent = "";
      if (andGo) planTrip(res[0]); else renderSugg(res);
    }).catch(function (e) {
      if (e && e.name === "AbortError") return;
      renderSugg(null);
      $("trip-status").textContent = (e && e.message === "none") ? "Could not find that place. Try a city or a full address." : "The place search is not answering right now. Try a quick spot below, or try again in a moment.";
    });
  }
  function initTrip() {
    $("trip-quick").innerHTML = QUICK.map(function (q, i) { return '<button type="button" class="qbtn" data-i="' + i + '">' + esc(q.label) + "</button>"; }).join("");
    Array.prototype.forEach.call($("trip-quick").querySelectorAll("button"), function (b) {
      b.onclick = function () { planTrip(QUICK[parseInt(b.getAttribute("data-i"), 10)]); };
    });
    var q = $("trip-q");
    q.addEventListener("input", function () {
      clearTimeout(geoTimer);
      var v = q.value.trim();
      if (v.length < 3) { renderSugg(null); return; }
      geoTimer = setTimeout(function () { lookup(v, false); }, 700);
    });
    $("trip-form").addEventListener("submit", function (e) {
      e.preventDefault();
      clearTimeout(geoTimer);
      var v = q.value.trim();
      if (v.length < 2) return;
      var ul = $("trip-sugg");
      if (!ul.hidden && ul._list && ul._list.length && ul._q === v) { planTrip(ul._list[0]); return; }
      lookup(v, true);
    });
  }

  function show(key) {
    var v = getView(key);
    if (!v) { key = "near"; v = getView(key); }
    current = key;
    $("trip").hidden = key !== "trip";
    items = (v.cams || []).map(function (c) { return c; });
    (v.gaps || []).forEach(function (g, i) {
      items.push({ gap: true, n: (v.cams || []).length + i + 1, name: g.name, district: g.district, miles: g.miles, pos: g.pos, status: "gray", word: "No public picture" });
    });
    renderTabs(); renderVerdict(v); renderMap(v); renderList();
    $("gapnote").textContent = v.gap_note || "";
    if (key === "trip") setTripStatus();
    var tab = $("tabs").querySelector('[aria-selected="true"]');
    if (tab && tab.scrollIntoView) tab.scrollIntoView({ block: "nearest", inline: "center" });
  }

  function stamp() {
    $("updated").textContent = "Updated " + DATA.generated_label;
    var age = (Date.now() - new Date(DATA.generated_at).getTime()) / 60000;
    $("stale").textContent = age > 120 ? "This is " + (age > 1440 ? Math.round(age / 1440) + " day(s)" : Math.round(age / 60) + " hours") + " old" : "";
  }

  function boot() {
    fetch("data.json?v=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      DATA = d; ver = encodeURIComponent(d.generated_at);
      stamp();
      var key = (location.hash || "#near").slice(1);
      show(key);
      window.addEventListener("hashchange", function () { show((location.hash || "#near").slice(1)); });
    }).catch(function (e) {
      $("updated").textContent = "Could not load data";
      $("verdict").innerHTML = "<div><b>Could not load camera data</b><span>" + esc(e.message || e) + "</span></div>";
    });
  }
  $("lb-close").onclick = closeBox;
  $("lb-prev").onclick = function () { openBox(idx - 1); };
  $("lb-next").onclick = function () { openBox(idx + 1); };
  $("lightbox").onclick = function (e) { if (e.target === $("lightbox")) closeBox(); };
  document.addEventListener("keydown", function (e) {
    if ($("lightbox").hidden) return;
    if (e.key === "Escape") closeBox();
    if (e.key === "ArrowLeft") openBox(idx - 1);
    if (e.key === "ArrowRight") openBox(idx + 1);
  });
  initTrip();
  boot();
})();
