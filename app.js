(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); };
  var COLORS = { green: "#2fbf71", yellow: "#f2b705", red: "#e5484d", gray: "#7d8b99" };
  var EMOJI = { green: "✅", yellow: "🟡", red: "🚨", gray: "🌫️" };
  var DATA = null, map, layer, current = "near", items = [], idx = 0, ver = "";

  function views() {
    var v = [{ key: "near", name: "Near home", level: DATA.near.level }];
    DATA.routes.forEach(function (r) { v.push({ key: r.key, name: r.name, level: r.level }); });
    return v;
  }
  function getView(key) {
    if (key === "near") return { key: "near", name: "Near home", verdict: DATA.near.verdict, level: DATA.near.level, cams: DATA.near.cams, gaps: [], line: null, via: "The 16 cameras around San Angelo, the Concho Valley highways and Midland-Odessa", gap_note: "" };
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
      title = v.level === "green" ? "All " + v.cams.length + " nearby cameras look clear" : (v.level === "gray" ? "No pictures right now" : "Something to glance at near home");
    }
    var sub = v.key === "near" ? (v.verdict ? v.verdict.split(" | ").join(" · ") : "") : ("Via " + v.via);
    $("verdict").className = "verdict " + v.level;
    $("verdict").innerHTML = '<div class="big">' + EMOJI[v.level] + '</div><div><b>' + esc(title) + "</b><span>" + esc(sub) + "</span></div>";
  }

  function pinIcon(n, status, extra) {
    return L.divIcon({ className: "", html: '<div class="pin ' + status + (extra || "") + '">' + n + "</div>", iconSize: [30, 30], iconAnchor: [15, 15] });
  }

  function renderMap(v) {
    if (!map) {
      map = L.map("map", { scrollWheelZoom: false, tap: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      map.on("click", function () { map.scrollWheelZoom.disable(); });
      map.on("focus", function () { map.scrollWheelZoom.enable(); });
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
    items.forEach(function (c, i) {
      var pos = c.gap ? c.pos : [c.lat, c.lon];
      pts.push(pos);
      var m = L.marker(pos, { icon: pinIcon(c.n, c.status), zIndexOffset: c.gap ? 100 : 300 }).addTo(layer);
      m.bindTooltip(c.name, { direction: "top", offset: [0, -14] });
      m.on("click", function () { openBox(i); });
    });
    map.invalidateSize();
    map.fitBounds(L.latLngBounds(pts).pad(0.08));
  }

  function renderList() {
    var h = "";
    items.forEach(function (c, i) {
      var thumb = c.img ? '<img class="thumb" loading="lazy" src="' + imgUrl(c) + '" alt="">' : '<div class="nothumb">No public picture</div>';
      var sub = c.gap ? "TxDOT " + esc(c.district) + " camera, about mile " + esc(c.miles) : esc(c.word) + (c.time ? " · " + esc(c.time) : "") + (c.miles != null ? " · about mile " + c.miles : "");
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
    m.textContent = msg || "Live video is not available right now. Showing the latest picture instead.";
    m.hidden = false;
    var b = $("lb-live-btn"); if (b) { b.disabled = false; b.textContent = "▶ Watch live"; }
  }

  function startLive() {
    var c = items[idx];
    if (!c || !c.dt) return;
    var my = ++liveToken;
    var btn = $("lb-live-btn"); if (btn) { btn.disabled = true; btn.textContent = "Starting live video..."; }
    var m = $("lb-live-msg"); m.hidden = true;
    getLiveList().then(function (list) {
      if (my !== liveToken) return;
      var url = list[c.dt];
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

  function toggleLive() {
    var btn = $("lb-live-btn");
    if (btn && btn.getAttribute("data-playing") === "1") {
      stopLive();
      var c = items[idx];
      if (c && c.img) $("lb-img").style.display = "block";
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
    } else {
      h += '<span class="chip ' + c.status + '">' + esc(c.word) + '</span><span class="meta">Picture taken ' + esc(c.time) + "</span>";
      h += "<p>" + esc(c.note) + "</p>";
      var bits = [];
      if (c.vehicles != null) bits.push(c.vehicles + " vehicle" + (c.vehicles === 1 ? "" : "s") + " seen");
      if (c.weather) bits.push(c.weather);
      if (c.miles != null) bits.push("about mile " + c.miles + " from San Angelo");
      if (c.off_route > 8) bits.push("about " + Math.round(c.off_route) + " miles off the main route");
      if (bits.length) h += '<p class="meta">' + esc(bits.join(" · ")) + "</p>";
      if (c.second) { var sp = String(c.second).split(":"); h += '<p class="meta">Second opinion from ' + esc(sp[0]) + ": " + esc(sp[1] === "confirmed" ? "confirmed the first read" : sp[1] === "overturned" ? "did not see the problem, so this shows its verdict" : "was unavailable") + "</p>"; }
      if (c.fun) h += '<p class="fun">👀 ' + esc(c.fun) + "</p>";
      if (c.dt) h += '<p class="live-row"><button class="live-btn" id="lb-live-btn">▶ Watch live</button> <span class="meta">Public live video from DriveTexas, muted</span></p>';
    }
    $("lb-body").innerHTML = h;
    var lb = $("lb-live-btn"); if (lb) lb.onclick = toggleLive;
    $("lightbox").hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeBox() { stopLive(); $("lightbox").hidden = true; document.body.style.overflow = ""; }

  function show(key) {
    var v = getView(key);
    if (!v) { key = "near"; v = getView(key); }
    current = key;
    items = (v.cams || []).map(function (c) { return c; });
    (v.gaps || []).forEach(function (g, i) {
      items.push({ gap: true, n: (v.cams || []).length + i + 1, name: g.name, district: g.district, miles: g.miles, pos: g.pos, status: "gray", word: "No public picture" });
    });
    renderTabs(); renderVerdict(v); renderMap(v); renderList();
    $("gapnote").textContent = v.gap_note || "";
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
  boot();
})();
