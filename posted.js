/* Gearizo studio: the Posted page — how each posted video did, and what to do next.
 *
 * Numbers come from docs "stats" (nas/gz_stats.py fills them for 90 days after posting). This file only reads
 * them: app.js hands over its data through window.gzPostedCtx() and calls gzPosted.render() when the page is
 * open. The AI review is written by the server (notify, action "posted_review") and kept per person in
 * data/users/<id>/posted-review.
 *
 * Measures
 *   Views            plays across the chosen platforms
 *   Reach            accounts that saw it (Instagram, Facebook)
 *   Engagement rate  (likes + comments + shares + saves) / reach, or / views where there is no reach
 *   Saves + shares   the strongest signals that a video is worth keeping or passing on
 *   Avg watch        seconds watched per view (IG Reels, Facebook); with the video's length, the share watched
 *   Views at 7 days  for comparing older and newer posts fairly (all platforms together)
 */
(function () {
  "use strict";
  var DAY = 864e5;
  var PERIODS = [{ id: "30", s: "30 days" }, { id: "90", s: "90 days" }, { id: "month", s: "This month" }, { id: "all", s: "All" }];
  var PLATS = [{ id: "all", s: "All", keys: null }, { id: "ig", s: "Instagram", keys: ["ig"] }, { id: "fb", s: "Facebook", keys: ["fb"] },
               { id: "tt", s: "TikTok", keys: ["tt_gz", "tt_my", "tt_sg", "tt_hf"] }];
  var SLOTS = [{ id: "morning", s: "Morning 6–11am", a: 6, b: 11 }, { id: "midday", s: "Midday 11am–3pm", a: 11, b: 15 },
               { id: "afternoon", s: "Afternoon 3–7pm", a: 15, b: 19 }, { id: "night", s: "Night 7pm–12am", a: 19, b: 24 },
               { id: "late", s: "Late 12–6am", a: 0, b: 6 }];
  var DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var COLS = [["code", "Post"], ["at", "Posted"], ["views", "Views"], ["v7", "7-day views"], ["reach", "Reach"], ["er", "Eng. rate"],
              ["ss", "Saves + shares"], ["watch", "Avg watch"]];

  var st = { cal: null, period: "30", plat: "all", sort: "at", dir: -1, review: null, reviewLoaded: false, busy: false, lang: "zh", err: "" };
  try { var saved = JSON.parse(localStorage.getItem("gz-posted-v1") || "{}"); ["period", "plat", "sort", "dir", "lang"].forEach(function (k) { if (saved[k] != null) st[k] = saved[k]; }); } catch (e) {}
  function remember() { try { localStorage.setItem("gz-posted-v1", JSON.stringify({ period: st.period, plat: st.plat, sort: st.sort, dir: st.dir, lang: st.lang })); } catch (e) {} }

  var C = null;   // app context, refreshed on every render
  function $(id) { return document.getElementById(id); }
  function esc(s) { return C.esc(s); }
  function n(x) { return C.fmtN(x); }
  function pct(x, d) { return x == null || !isFinite(x) ? "–" : (x * 100).toFixed(d == null ? 1 : d) + "%"; }
  function secs(x) { return x == null ? "–" : x < 60 ? x.toFixed(1).replace(/\.0$/, "") + "s" : Math.floor(x / 60) + "m " + Math.round(x % 60) + "s"; }
  function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function dstr(ms) { var d = new Date(ms); return d.getDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]; }

  /* ---------- one row per posted item ---------- */
  // range: {from, to} for the calendar's month; otherwise the period picked at the top
  function rowsFor(range) {
    var now = Date.now(), from = 0, to = Infinity;
    if (range) { from = range.from; to = range.to; }
    else if (st.period === "30") from = now - 30 * DAY;
    else if (st.period === "90") from = now - 90 * DAY;
    else if (st.period === "month") { var d = new Date(); from = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
    var keys = (PLATS.find(function (p) { return p.id === st.plat; }) || PLATS[0]).keys;
    var out = [];
    C.items.forEach(function (it) {
      if (it.status !== "posted" || it.team === "ecomm") return;
      var at = it.postedAt || it.postAt || 0;
      if (!at || at < from || at >= to) return;
      var s = C.stats[it.id] || {}, p = s.p || {};
      var ks = Object.keys(p).filter(function (k) { return !keys || keys.indexOf(k) >= 0; });
      if (keys && !ks.length) return;     // not on that platform
      function sum(f) { var has = ks.some(function (k) { return p[k][f] != null; }); return has ? ks.reduce(function (a, k) { return a + (p[k][f] || 0); }, 0) : null; }
      var views = sum("views"), reach = sum("reach"), likes = sum("likes"), comments = sum("comments"), shares = sum("shares"), saves = sum("saves");
      var eng = (likes || 0) + (comments || 0) + (shares || 0) + (saves || 0);
      var base = reach || views;
      var w = ks.filter(function (k) { return p[k].avgWatch != null && p[k].views; });
      var wv = w.reduce(function (a, k) { return a + p[k].views; }, 0);
      var watch = wv ? w.reduce(function (a, k) { return a + p[k].avgWatch * p[k].views; }, 0) / wv : null;
      var len = s.len || 0;
      var v7 = null;
      if (!keys && now - at >= 7 * DAY) {
        var pts = (s.h || []).filter(function (x) { return x[0] <= at + 7.5 * DAY; });
        if (pts.length) v7 = pts[pts.length - 1][1];
      }
      out.push({ it: it, id: it.id, code: it.code || "", title: it.title || "Untitled", at: at, views: views, reach: reach, likes: likes,
        comments: comments, shares: shares, saves: saves, eng: eng, er: base ? eng / base : null,
        ss: shares == null && saves == null ? null : (shares || 0) + (saves || 0), watch: watch, len: len,
        watchPct: watch != null && len ? Math.min(1, watch / len) : null, v7: v7, plats: ks, hasNums: ks.length > 0,
        series: it.series, langs: it.langs || [], kind: it.kind || "", need: s.need || [] });
    });
    return out;
  }

  /* ---------- groups: which kind of post does best ---------- */
  function groupBy(rows, keyFn, nameFn) {
    var g = {};
    rows.forEach(function (r) { [].concat(keyFn(r)).forEach(function (k) { if (k == null || k === "") return; (g[k] = g[k] || []).push(r); }); });
    return Object.keys(g).map(function (k) {
      var list = g[k];
      return { k: k, name: nameFn(k), n: list.length, views: median(list.map(function (r) { return r.views || 0; })),
        er: avg(list.filter(function (r) { return r.er != null; }).map(function (r) { return r.er; })),
        watchPct: avg(list.filter(function (r) { return r.watchPct != null; }).map(function (r) { return r.watchPct; })) };
    }).sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
  }
  function slotOf(ms) { var h = new Date(ms).getHours(); var s = SLOTS.find(function (x) { return h >= x.a && h < x.b; }); return s ? s.id : ""; }
  function groups(rows) {
    var withNums = rows.filter(function (r) { return r.hasNums; });
    var langName = {}; C.LANGS.forEach(function (l) { langName[l.id] = l.name; });
    return [
      { t: "Series", list: groupBy(withNums, function (r) { return r.series; }, function (k) { return (C.sMap[k] || {}).name || k; }) },
      { t: "Language", list: groupBy(withNums, function (r) { return r.langs; }, function (k) { return langName[k] || k; }) },
      { t: "Footage", list: groupBy(withNums, function (r) { return r.kind; }, function (k) { return k === "ai" ? "AI video" : k === "real" ? "Real footage" : k; }) },
      { t: "Platform", list: platGroups(rows) },
      { t: "Day", list: groupBy(withNums, function (r) { return String(new Date(r.at).getDay()); }, function (k) { return DOW[k]; }) },
      { t: "Time", list: groupBy(withNums, function (r) { return slotOf(r.at); }, function (k) { return (SLOTS.find(function (s) { return s.id === k; }) || {}).s || k; }) },
      { t: "Length", list: groupBy(withNums.filter(function (r) { return r.len; }), function (r) { return r.len < 20 ? "short" : r.len <= 45 ? "mid" : "long"; },
          function (k) { return k === "short" ? "Under 20s" : k === "mid" ? "20–45s" : "Over 45s"; }) }
    ].filter(function (g) { return g.list.length > 1; });
  }
  function platGroups(rows) {
    var g = {};
    rows.forEach(function (r) {
      var p = (C.stats[r.id] || {}).p || {};
      Object.keys(p).forEach(function (k) {
        var x = p[k], key = k.indexOf("tt_") === 0 ? "tt" : k;
        var o = g[key] = g[key] || { views: [], er: [], watch: [] };
        o.views.push(x.views || 0);
        var e = (x.likes || 0) + (x.comments || 0) + (x.shares || 0) + (x.saves || 0), b = x.reach || x.views;
        if (b) o.er.push(e / b);
        if (x.avgWatch != null && r.len) o.watch.push(Math.min(1, x.avgWatch / r.len));
      });
    });
    var nm = { ig: "Instagram", fb: "Facebook", tt: "TikTok" };
    return Object.keys(g).map(function (k) { return { k: k, name: nm[k] || k, n: g[k].views.length, views: median(g[k].views), er: avg(g[k].er), watchPct: avg(g[k].watch) }; })
      .sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
  }

  /* ---------- what to do next: rules on the numbers ---------- */
  function tips(rows, gs) {
    var out = [], R = rows.filter(function (r) { return r.hasNums && r.views; });
    if (R.length < 3) return [{ k: "info", t: "Not enough posts with numbers yet", d: "Tips start once 3 or more posts in this period have numbers. Numbers come in a few hours after posting." }];
    var mv = median(R.map(function (r) { return r.views; })), mer = median(R.filter(function (r) { return r.er != null; }).map(function (r) { return r.er; }));
    function lbl(r) { return '<button type="button" class="ptl" data-open="' + esc(r.id) + '">' + esc((r.code ? r.code + " " : "") + r.title) + "</button>"; }
    // Winners: well above the median on views or engagement
    var win = R.filter(function (r) { return r.views >= mv * 1.5 || (mer && r.er != null && r.er >= mer * 1.5 && r.views >= mv * 0.5); })
      .sort(function (a, b) { return b.views - a.views; }).slice(0, 3);
    if (win.length) out.push({ k: "good", t: "Make more like these", d: win.map(function (r) {
      return lbl(r) + " — " + n(r.views) + " views (typical " + n(Math.round(mv)) + ")" + (r.er != null ? ", " + pct(r.er) + " engagement" : ""); }).join("<br>") +
      "<br>Same topic, hook or format next month; a follow-up or part 2 rides on the interest." });
    // Boost: people who saw it engaged, but few saw it
    var boost = R.filter(function (r) { return mer && r.er != null && r.er >= mer * 1.4 && r.views < mv; }).slice(0, 2);
    if (boost.length) out.push({ k: "boost", t: "Worth boosting", d: boost.map(lbl).join(", ") + " — high engagement, low reach. A small Meta boost (RM30–50) to similar audiences usually pays off here." });
    // Hook: people leave early
    var weak = R.filter(function (r) { return (r.watchPct != null && r.watchPct < 0.3) || (r.watch != null && r.watch < 3); });
    if (weak.length) out.push({ k: "warn", t: "People leave early", d: weak.slice(0, 4).map(function (r) {
      return lbl(r) + " — avg " + secs(r.watch) + (r.len ? " of " + secs(r.len) + " (" + pct(r.watchPct, 0) + ")" : ""); }).join("<br>") +
      "<br>Open with the problem or the result in the first 2 seconds (text on screen too), cut the intro, and show the product working before explaining it." });
    // Save-worthy
    var sv = R.filter(function (r) { return r.views && r.ss != null && r.ss / r.views >= 0.02; }).sort(function (a, b) { return b.ss / b.views - a.ss / a.views; }).slice(0, 3);
    if (sv.length) out.push({ k: "good", t: "People keep and share these", d: sv.map(function (r) { return lbl(r) + " — " + n(r.ss) + " saves + shares"; }).join("<br>") +
      "<br>Useful how-to and checklist videos travel furthest: turn them into a series and repost the best as a carousel." });
    // Best and worst groups
    gs.forEach(function (g) {
      if (["Series", "Language", "Footage", "Platform"].indexOf(g.t) < 0) return;
      var ok = g.list.filter(function (x) { return x.n >= 2; });
      if (ok.length < 2) return;
      var best = ok[0], worst = ok[ok.length - 1];
      if (best.views && worst.views != null && best.views >= (worst.views || 1) * 1.5)
        out.push({ k: "info", t: g.t + ": " + best.name + " does best", d: best.name + " gets " + n(Math.round(best.views)) + " views per post (median, " + best.n + " posts), " +
          worst.name + " " + n(Math.round(worst.views || 0)) + " (" + worst.n + "). " + (g.t === "Platform" ? "Put first versions and the best hooks there; adapt the rest." : "Lean the plan towards " + best.name + ".") });
    });
    // When to post
    ["Day", "Time"].forEach(function (t) {
      var g = gs.find(function (x) { return x.t === t; }); if (!g) return;
      var ok = g.list.filter(function (x) { return x.n >= 2; });
      if (ok.length >= 2 && ok[0].views >= (ok[ok.length - 1].views || 1) * 1.3)
        out.push({ k: "info", t: "Best " + (t === "Day" ? "day" : "time") + ": " + ok[0].name, d: "Median " + n(Math.round(ok[0].views)) + " views there against " + n(Math.round(ok[ok.length - 1].views || 0)) + " on " + ok[ok.length - 1].name + ". Schedule the strongest videos then." });
    });
    // Length
    var lg = gs.find(function (x) { return x.t === "Length"; });
    if (lg) { var lw = lg.list.filter(function (x) { return x.watchPct != null && x.n >= 2; }).sort(function (a, b) { return b.watchPct - a.watchPct; });
      if (lw.length >= 2 && lw[0].watchPct - lw[lw.length - 1].watchPct >= 0.1) out.push({ k: "info", t: "Length: " + lw[0].name + " holds people best", d: lw[0].name + " videos are watched " + pct(lw[0].watchPct, 0) + " through, " + lw[lw.length - 1].name + " " + pct(lw[lw.length - 1].watchPct, 0) + "." }); }
    // How often
    var span = Math.max(7, (Date.now() - Math.min.apply(null, rows.map(function (r) { return r.at; }))) / DAY), perWeek = rows.length / (span / 7);
    if (perWeek < 3) out.push({ k: "warn", t: "Post more often", d: "About " + perWeek.toFixed(1) + " posts a week in this period. 3–5 a week gives the algorithm enough to learn who to show Gearizo to." });
    // Missing numbers
    var need = {}; rows.forEach(function (r) { r.need.forEach(function (k) { need[k] = 1; }); });
    if (need.ig_insights) out.push({ k: "warn", t: "Instagram reach, saves and watch time are missing", d: "Connect Facebook again in Team > Social so the studio may read Instagram insights." });
    if (need.tt_list) out.push({ k: "warn", t: "TikTok numbers are missing", d: "They show once the TikTok app is allowed to read the accounts' videos (video.list)." });
    return out;
  }

  /* ---------- drawing ---------- */
  function segs(name, list, cur) {
    return '<div class="pseg" role="group" aria-label="' + name + '">' + list.map(function (x) {
      return '<button type="button" data-' + name + '="' + x.id + '" aria-pressed="' + (x.id === cur) + '">' + x.s + "</button>"; }).join("") + "</div>";
  }
  function tile(v, l, sub) { return '<div class="ptile"><b>' + v + "</b><span>" + l + "</span>" + (sub ? "<i>" + sub + "</i>" : "") + "</div>"; }
  function chart(rows) {
    var R = rows.filter(function (r) { return r.views != null; }).sort(function (a, b) { return a.at - b.at; });
    if (R.length < 2) return "";
    var W = 640, H = 170, pad = 22, mx = Math.max.apply(null, R.map(function (r) { return r.views; })) || 1, bw = Math.max(4, Math.min(28, (W - pad) / R.length - 4));
    var med = median(R.map(function (r) { return r.views; })), my = H - 18 - (med / mx) * (H - 34);
    var bars = R.map(function (r, i) {
      var x = pad + i * ((W - pad) / R.length) + 2, h = Math.max(2, (r.views / mx) * (H - 34)), col = (C.sMap[r.series] || {}).c || "var(--ink-3)";
      return '<rect x="' + x.toFixed(1) + '" y="' + (H - 18 - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + col + '" data-open="' + esc(r.id) + '"><title>' +
        esc((r.code ? r.code + " " : "") + r.title + " · " + dstr(r.at) + " · " + n(r.views) + " views") + "</title></rect>";
    }).join("");
    var series = {}; R.forEach(function (r) { series[r.series] = 1; });
    return '<div class="pcard"><div class="pcard-h"><b>Views per post</b><span class="hint">Oldest to newest · dashed line = typical (median) post · tap a bar to open it</span></div>' +
      '<svg class="pchart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Views per post">' +
      '<text x="0" y="12" class="pax">' + n(mx) + '</text><text x="0" y="' + (H - 20) + '" class="pax">0</text>' + bars +
      '<line x1="' + pad + '" x2="' + W + '" y1="' + my.toFixed(1) + '" y2="' + my.toFixed(1) + '" class="pmed"/></svg>' +
      '<div class="plegend">' + Object.keys(series).map(function (k) { var s = C.sMap[k] || {}; return '<span><i style="background:' + (s.c || "var(--ink-3)") + '"></i>' + esc(s.name || k) + "</span>"; }).join("") + "</div></div>";
  }
  /* ---------- calendar: what went out each day, with its cover ---------- */
  var MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function calendar() {
    var now = new Date();
    if (!st.cal) st.cal = { y: now.getFullYear(), m: now.getMonth() };
    var y = st.cal.y, m = st.cal.m, first = new Date(y, m, 1), next = new Date(y, m + 1, 1);
    var rows = rowsFor({ from: first.getTime(), to: next.getTime() }), byDay = {};
    rows.forEach(function (r) { var d = new Date(r.at).getDate(); (byDay[d] = byDay[d] || []).push(r); });
    Object.keys(byDay).forEach(function (d) { byDay[d].sort(function (a, b) { return a.at - b.at; }); });
    var offset = (first.getDay() + 6) % 7, dim = new Date(y, m + 1, 0).getDate(), cells = "";
    var today = now.getFullYear() === y && now.getMonth() === m ? now.getDate() : 0;
    var mv = median(rows.filter(function (r) { return r.views; }).map(function (r) { return r.views; })) || 0;
    for (var i = 0; i < offset; i++) cells += '<div class="pcd empty"></div>';
    for (var d = 1; d <= dim; d++) {
      var list = byDay[d] || [];
      cells += '<div class="pcd' + (d === today ? " today" : "") + (list.length ? " has" : "") + '"><span class="pcdn">' + d + "</span>" +
        list.slice(0, 3).map(function (r) {
          var cv = C.coverOf ? C.coverOf(r.it) : "", col = (C.sMap[r.series] || {}).c || "var(--ink-3)";
          var flag = r.views && mv ? (r.views >= mv * 1.5 ? " up" : r.views <= mv * 0.5 ? " down" : "") : "";
          return '<button type="button" class="pcp' + flag + '" data-open="' + esc(r.id) + '" style="--s:' + col + '" title="' +
            esc((r.code ? r.code + " " : "") + r.title + " · " + (r.views != null ? n(r.views) + " views" : "no numbers yet")) + '">' +
            (cv ? '<img src="/_blob/' + esc(cv) + '" alt="" loading="lazy">' : '<i>' + esc(r.code || "") + "</i>") +
            (r.views != null ? "<b>" + n(r.views) + "</b>" : "") + "</button>";
        }).join("") + (list.length > 3 ? '<span class="pcmore">+' + (list.length - 3) + "</span>" : "") + "</div>";
    }
    var tot = rows.reduce(function (a, r) { return a + (r.views || 0); }, 0);
    return '<div class="pcard pcal"><div class="pcard-h"><b>Calendar</b><span class="pcalnav"><button type="button" class="btn sm ghost" data-cal="-1" aria-label="Previous month">‹</button>' +
      "<strong>" + MON[m] + " " + y + '</strong><button type="button" class="btn sm ghost" data-cal="1" aria-label="Next month">›</button>' +
      (today ? "" : '<button type="button" class="btn sm ghost" data-cal="0">This month</button>') + "</span>" +
      '<span class="hint">' + rows.length + " posted · " + n(tot) + " views · green / red edge = 50% above / below the month's typical post</span></div>" +
      '<div class="pcgrid">' + ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (x) { return '<span class="pcdow">' + x + "</span>"; }).join("") + cells + "</div></div>";
  }

  function table(rows) {
    var R = rows.slice().sort(function (a, b) {
      var k = st.sort, x = k === "code" ? (a.code + a.title) : a[k], y = k === "code" ? (b.code + b.title) : b[k];
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (x > y ? 1 : x < y ? -1 : 0) * st.dir; });
    var head = COLS.map(function (c) { return '<button type="button" class="pth" data-sort="' + c[0] + '"' + (st.sort === c[0] ? ' aria-sort="' + (st.dir > 0 ? "ascending" : "descending") + '"' : "") + ">" + c[1] + (st.sort === c[0] ? (st.dir > 0 ? " ↑" : " ↓") : "") + "</button>"; }).join("");
    var mv = median(R.filter(function (r) { return r.views; }).map(function (r) { return r.views; })) || 0;
    var body = R.map(function (r) {
      var flag = r.views && mv ? (r.views >= mv * 1.5 ? "up" : r.views <= mv * 0.5 ? "down" : "") : "";
      return '<div class="ptr" data-open="' + esc(r.id) + '" role="button" tabindex="0">' +
        '<span class="pt-t">' + (flag ? '<em class="pf ' + flag + '">' + (flag === "up" ? "▲" : "▼") + "</em>" : "") + "<b>" + esc(r.code) + "</b> " + esc(r.title) + "</span>" +
        "<span>" + dstr(r.at) + "</span><span class=\"big\">" + n(r.views) + "</span><span>" + n(r.v7) + "</span><span>" + n(r.reach) + "</span><span>" + pct(r.er) + "</span><span>" + n(r.ss) + "</span>" +
        "<span>" + (r.watch == null ? "–" : secs(r.watch) + (r.watchPct != null ? " · " + pct(r.watchPct, 0) : "")) + "</span></div>";
    }).join("");
    return '<div class="pcard"><div class="pcard-h"><b>Posts</b><span class="hint">▲ / ▼ = 50% above or below the typical post · tap a row to open it</span></div>' +
      '<div class="ptab"><div class="ptr ph">' + head + "</div>" + (body || '<p class="hint">No posts in this period.</p>') + "</div></div>";
  }
  function breakdown(gs) {
    if (!gs.length) return "";
    return '<div class="pcard"><div class="pcard-h"><b>What works best</b><span class="hint">Median views per post · average engagement rate · average share of the video watched</span></div><div class="pgrid">' +
      gs.map(function (g) {
        var mx = Math.max.apply(null, g.list.map(function (x) { return x.views || 0; })) || 1;
        return '<div class="pgrp"><div class="pgr pgh"><h4>' + g.t + '</h4><span></span><span class="pgv">Views</span><span class="pgv">Eng.</span><span class="pgv">Watched</span></div>' + g.list.map(function (x) {
          return '<div class="pgr"><span class="pgn">' + esc(x.name) + " <i>" + x.n + "</i></span>" +
            '<span class="pgb"><i style="width:' + Math.max(3, (x.views || 0) / mx * 100).toFixed(0) + '%"></i></span>' +
            '<span class="pgv">' + n(Math.round(x.views || 0)) + "</span><span class=\"pgv\">" + pct(x.er) + "</span><span class=\"pgv\">" + pct(x.watchPct, 0) + "</span></div>";
        }).join("") + "</div>";
      }).join("") + "</div></div>";
  }
  function reviewHtml() {
    var r = st.review, can = !!(window.gzAI && window.gzAI.review);
    var head = '<div class="pcard-h"><b>AI review</b><span class="hint">' + (r && r.at ? "Written " + dstr(r.at) + (r.period ? " · " + esc(r.period) : "") : "A written read of this period and what to do next month") + "</span></div>";
    var ctl = can ? '<div class="prev-c"><select id="pRevLang" aria-label="Language"><option value="zh"' + (st.lang === "zh" ? " selected" : "") + '>中文</option><option value="en"' + (st.lang === "en" ? " selected" : "") +
      '>English</option></select><button type="button" class="btn sm primary" data-review' + (st.busy ? " disabled" : "") + ">" + (st.busy ? "Writing…" : r ? "Write again" : "Write review") + "</button></div>"
      : '<p class="hint">The AI review needs the latest notify function deployed in Supabase.</p>';
    return '<div class="pcard prev">' + head + (st.err ? '<p class="perr">' + esc(st.err) + "</p>" : "") +
      (r && r.text ? '<div class="prev-t">' + esc(r.text) + "</div>" : "") + ctl + "</div>";
  }

  function render() {
    C = window.gzPostedCtx && window.gzPostedCtx();
    var box = $("postedView"); if (!C || !box) return;
    style();
    if (!st.reviewLoaded) loadReview();
    var rows = rowsFor(), withN = rows.filter(function (r) { return r.hasNums; });
    var views = withN.reduce(function (a, r) { return a + (r.views || 0); }, 0);
    var ers = withN.filter(function (r) { return r.er != null; }).map(function (r) { return r.er; });
    var ss = withN.reduce(function (a, r) { return a + (r.ss || 0); }, 0);
    var ws = withN.filter(function (r) { return r.watch != null; });
    var wp = withN.filter(function (r) { return r.watchPct != null; });
    var gs = groups(rows), tp = tips(rows, gs);
    var html = '<div class="pbar">' + segs("period", PERIODS, st.period) + segs("plat", PLATS, st.plat) + "</div>" +
      '<div class="ptiles">' + tile(rows.length, "posts", withN.length < rows.length ? (rows.length - withN.length) + " without numbers yet" : "") +
      tile(n(views), "views", withN.length ? n(Math.round(median(withN.map(function (r) { return r.views || 0; })))) + " typical post" : "") +
      tile(pct(avg(ers)), "engagement rate", "likes, comments, shares, saves ÷ reach") +
      tile(n(ss), "saves + shares", "") +
      tile(ws.length ? secs(avg(ws.map(function (r) { return r.watch; }))) : "–", "avg watch", wp.length ? pct(avg(wp.map(function (r) { return r.watchPct; })), 0) + " of the video" : "Instagram & Facebook") + "</div>" +
      calendar() +
      '<div class="pcols"><div class="pcard ptips"><div class="pcard-h"><b>What to do next</b><span class="hint">From the numbers in this period</span></div>' +
      tp.map(function (x) { return '<div class="ptip ' + x.k + '"><b>' + esc(x.t) + "</b><p>" + x.d + "</p></div>"; }).join("") + "</div>" + reviewHtml() + "</div>" +
      chart(withN) + table(rows) + breakdown(gs);
    if (box._h !== html) { box.innerHTML = html; box._h = html; }
  }

  /* ---------- AI review ---------- */
  function loadReview() {
    st.reviewLoaded = true;
    if (!C.db || !C.myId || C.mode !== "db") return;
    C.db.collection("data/users/" + C.myId).doc("posted-review").get().then(function (s) {
      if (s && s.exists) { st.review = s.data() || null; render(); }
    }).catch(function () {});
  }
  function summary(rows, gs) {
    var R = rows.filter(function (r) { return r.hasNums; }).sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
    var langName = {}; C.LANGS.forEach(function (l) { langName[l.id] = l.name; });
    function line(r) {
      return [r.code, r.title, dstr(r.at), DOW[new Date(r.at).getDay()] + " " + new Date(r.at).getHours() + ":00", (C.sMap[r.series] || {}).name || r.series,
        r.langs.map(function (l) { return langName[l] || l; }).join("/"), r.kind === "ai" ? "AI video" : r.kind === "real" ? "real footage" : "",
        "platforms " + r.plats.join("/"), "views " + (r.views == null ? "?" : r.views), "reach " + (r.reach == null ? "?" : r.reach),
        "likes " + (r.likes || 0), "comments " + (r.comments || 0), "shares " + (r.shares == null ? "?" : r.shares), "saves " + (r.saves == null ? "?" : r.saves),
        "ER " + pct(r.er), "avg watch " + (r.watch == null ? "?" : secs(r.watch)) + (r.len ? " of " + secs(r.len) : "")].filter(Boolean).join(" | ");
    }
    var list = R.length > 40 ? R.slice(0, 20).concat(R.slice(-20)) : R;
    var g = gs.map(function (x) { return x.t + ": " + x.list.map(function (y) { return y.name + " (" + y.n + " posts, median views " + Math.round(y.views || 0) + ", ER " + pct(y.er) + ")"; }).join("; "); });
    return { posts: list.map(line).join("\n"), groups: g.join("\n") };
  }
  function writeReview() {
    if (st.busy || !window.gzAI || !window.gzAI.review) return;
    var rows = rowsFor(), gs = groups(rows), sm = summary(rows, gs);
    if (rows.filter(function (r) { return r.hasNums; }).length < 2) { st.err = "Need at least 2 posts with numbers in this period."; render(); return; }
    var per = (PERIODS.find(function (p) { return p.id === st.period; }) || {}).s + ((PLATS.find(function (p) { return p.id === st.plat; }) || {}).id !== "all" ? ", " + (PLATS.find(function (p) { return p.id === st.plat; }) || {}).s : "");
    st.busy = true; st.err = ""; render();
    window.gzAI.review({ lang: st.lang, period: per, posts: sm.posts, groups: sm.groups }).then(function (r) {
      st.review = { text: r.text || "", at: Date.now(), period: per, lang: st.lang };
      if (C.db && C.myId && C.mode === "db") C.db.collection("data/users/" + C.myId).doc("posted-review").set(st.review).catch(function () {});
    }).catch(function (e) { st.err = (e && e.message) || "Couldn't write the review. Try again."; })
      .then(function () { st.busy = false; render(); });
  }

  /* ---------- events ---------- */
  document.addEventListener("click", function (e) {
    var box = $("postedView"); if (!box || !box.contains(e.target) || !C) return;
    var b;
    if ((b = e.target.closest("[data-period]"))) { st.period = b.dataset.period; remember(); render(); return; }
    if ((b = e.target.closest("[data-plat]"))) { st.plat = b.dataset.plat; remember(); render(); return; }
    if ((b = e.target.closest("[data-sort]"))) { var k = b.dataset.sort; st.dir = st.sort === k ? -st.dir : (k === "code" ? 1 : -1); st.sort = k; remember(); render(); return; }
    if ((b = e.target.closest("[data-review]"))) { writeReview(); return; }
    if ((b = e.target.closest("[data-cal]"))) {
      var step = Number(b.dataset.cal), now = new Date();
      if (!step) st.cal = { y: now.getFullYear(), m: now.getMonth() };
      else { var t = new Date(st.cal.y, st.cal.m + step, 1); st.cal = { y: t.getFullYear(), m: t.getMonth() }; }
      render(); return;
    }
    if ((b = e.target.closest("[data-open]"))) { C.openItem(b.dataset.open); }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var r = e.target.closest && e.target.closest("#postedView .ptr[data-open]"); if (r && C) C.openItem(r.dataset.open);
  });
  document.addEventListener("change", function (e) { if (e.target && e.target.id === "pRevLang") { st.lang = e.target.value; remember(); } });

  var styled = false;
  function style() {
    if (styled) return; styled = true;
    var s = document.createElement("style");
    s.textContent = [
      "#postedView{display:flex;flex-direction:column;gap:14px}",
      ".pbar{display:flex;flex-wrap:wrap;gap:8px 12px}",
      ".pseg{display:inline-flex;gap:2px;padding:3px;border-radius:12px;background:var(--sunk)}",
      ".pseg button{border:0;background:none;padding:6px 12px;border-radius:9px;font:inherit;font-size:13px;font-weight:600;color:var(--ink-2);cursor:pointer}",
      ".pseg button[aria-pressed=true]{background:var(--surface);color:var(--ink);box-shadow:var(--hair)}",
      ".ptiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}",
      ".ptile,.pcard{background:var(--surface);border-radius:var(--r-lg,18px);box-shadow:var(--lift);padding:14px 16px}",
      ".ptile{display:flex;flex-direction:column;gap:2px}.ptile b{font-family:var(--display);font-size:26px;font-variant-numeric:tabular-nums;color:var(--ink)}",
      ".ptile span{font-size:13px;font-weight:600;color:var(--ink-2)}.ptile i{font-style:normal;font-size:12px;color:var(--ink-3)}",
      ".pcard{display:flex;flex-direction:column;gap:10px;min-width:0}.pcard-h{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 10px}",
      ".pcard-h b{font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-2)}",
      ".pcols{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:14px;align-items:start}@media(max-width:860px){.pcols{grid-template-columns:1fr}}",
      ".ptip{border-left:3px solid var(--ink-3);padding:2px 0 2px 10px}.ptip.good{border-color:var(--ready,#1E8C6B)}.ptip.warn{border-color:var(--review,#E2A21B)}.ptip.boost{border-color:var(--pink,#EC4E8E)}",
      ".ptip b{font-size:14px;color:var(--ink)}.ptip p{margin:3px 0 0;font-size:13px;line-height:1.5;color:var(--ink-2)}",
      ".ptl{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--ink);text-decoration:underline;text-decoration-color:var(--line);cursor:pointer}",
      ".prev-t{white-space:pre-wrap;font-size:13.5px;line-height:1.6;color:var(--ink)}.prev-c{display:flex;gap:8px;align-items:center}",
      ".prev-c select{border:0;background:var(--sunk);border-radius:10px;padding:6px 8px;font:inherit;font-size:13px;color:var(--ink)}.perr{margin:0;font-size:13px;color:var(--danger)}",
      ".pchart{width:100%;height:auto}.pchart rect{cursor:pointer}.pchart rect:hover{opacity:.75}.pax{font-size:10px;fill:var(--ink-3)}",
      ".pmed{stroke:var(--ink-2);stroke-dasharray:4 4;stroke-width:1}",
      ".plegend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--ink-2)}.plegend i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:5px}",
      ".ptab{overflow-x:auto}.ptr{display:grid;grid-template-columns:minmax(200px,2.4fr) 64px repeat(4,minmax(64px,1fr)) minmax(80px,1fr) minmax(96px,1.1fr);gap:8px;align-items:center;padding:8px 6px;border-top:1px solid var(--line);font-size:13px;font-variant-numeric:tabular-nums;min-width:720px;cursor:pointer}",
      ".ptr:hover{background:var(--sunk)}.ptr.ph{border-top:0;cursor:default}.ptr.ph:hover{background:none}",
      ".pth{border:0;background:none;padding:0;text-align:left;font:inherit;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-3);cursor:pointer}",
      ".pth[aria-sort]{color:var(--ink)}.pt-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ptr .big{font-family:var(--display);font-size:15px;font-weight:600}",
      ".pf{font-style:normal;font-size:11px;font-weight:700;margin-right:5px}.pf.up{color:var(--ready,#1E8C6B)}.pf.down{color:var(--danger)}",
      ".pgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px 22px}.pgrp h4{margin:0;font-size:13px;color:var(--ink)}",
      ".pgh .pgv{font-size:10.5px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--ink-3)}",
      ".pgr{display:grid;grid-template-columns:minmax(90px,1.2fr) minmax(40px,1fr) 46px 46px 56px;gap:6px;align-items:center;font-size:12.5px;padding:3px 0;font-variant-numeric:tabular-nums}",
      ".pgn{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink)}.pgn i{font-style:normal;color:var(--ink-3)}",
      ".pcalnav{display:inline-flex;align-items:center;gap:6px}.pcalnav strong{font-size:15px;min-width:132px;text-align:center}",
      ".pcgrid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}.pcdow{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-3);padding:0 2px}",
      ".pcd{min-height:96px;border-radius:12px;background:var(--sunk);box-shadow:inset 0 0 0 1px var(--line);padding:5px;display:flex;flex-direction:column;gap:5px;min-width:0}.pcd.empty{background:none;box-shadow:none}",
      ".pcd.today{box-shadow:inset 0 0 0 2px var(--pink,#EC4E8E)}.pcdn{font-size:12px;font-weight:600;color:var(--ink-2)}",
      ".pcp{position:relative;display:block;width:100%;aspect-ratio:4/5;border:0;padding:0;border-radius:9px;overflow:hidden;background:var(--s);cursor:pointer;box-shadow:inset 0 0 0 2px transparent}",
      ".pcp img{width:100%;height:100%;object-fit:cover;display:block}.pcp i{position:absolute;inset:0;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:700;color:#fff}",
      ".pcp b{position:absolute;left:3px;bottom:3px;padding:1px 5px;border-radius:6px;background:rgba(0,0,0,.6);color:#fff;font-size:10.5px;font-weight:700;font-variant-numeric:tabular-nums}",
      ".pcp.up{outline:3px solid var(--ready,#1E8C6B);outline-offset:-3px}.pcp.down{outline:3px solid var(--danger,#C8314F);outline-offset:-3px}.pcp:hover{opacity:.85}",
      ".pcmore{font-size:11px;font-weight:700;color:var(--ink-2);text-align:center}",
      "@media(max-width:600px){.pcd{min-height:64px;padding:3px;gap:3px;border-radius:8px}.pcgrid{gap:3px}.pcp b{font-size:9px;padding:0 3px}.pcdow{font-size:9.5px}}",
      ".pgb{height:8px;border-radius:4px;background:var(--sunk);overflow:hidden}.pgb i{display:block;height:100%;background:var(--blue,#125F4E);border-radius:4px}.pgv{text-align:right;color:var(--ink-2)}"
    ].join("\n");
    document.head.appendChild(s);
  }

  window.gzPosted = { render: render };
  if (window.gzPostedCtx && document.getElementById("postedView") && !document.getElementById("postedView").hidden) render();
})();
