#!/usr/bin/env python3
"""gz: the Tayarlo Studio command for AI helpers (Claude, Codex) on this Mac.

Read-only for now. Nothing here changes the app:
  gz list   [--brand mll|hofmann] [--status review,changes | --stage making] [--feedback] [--all] [--json]
  gz status CODE [--json]                  one project: versions, open review notes, scripts, T7 folder
  gz files  CODE [--to DIR] [--all]        save the screenshots/files attached to its review notes
  gz brands [--json]                       brands, code prefixes, platforms, who works on which

It signs in as the app's "AI" account, a normal content member, with the email and password in
~/.gearizo-secrets/ai.json. It never uses the Mac job's secret key, so it can only see and do what a teammate can.
Installed by the Mac's self-update with the other nas/ files; ~/.local/bin/gz runs it.
"""
import argparse, glob, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

URL = "https://ffuzrcjklnsepshbyswm.supabase.co"
ANON = "sb_publishable_Bm4cNt59CNVukLiPQoza7A_89cYfKIY"        # the app's public key (config.js), not a secret
SECRETS = os.path.expanduser("~/.gearizo-secrets")
CREDS = os.path.join(SECRETS, "ai.json")
SESSION = os.path.join(SECRETS, "ai-session.json")
T7 = "/Volumes/T7 Shield"
FILES_DIR = os.path.expanduser("~/.claude/gearizo-nas/feedback-files")

# Keep in step with BRANDS, STATUSES and PLATFORMS in app.js
BRANDS = [
    {"id": "mll", "name": "MLL", "prefix": "GZ", "ai": "Claude", "t7": "MLL", "approve": "Content Video/MLL Approve"},
    {"id": "hofmann", "name": "Hofmann", "prefix": "HF", "ai": "Codex", "t7": "Hofmann", "approve": "Content Video/Hofmann Approve"},
    {"id": "tayarlo", "name": "Tayarlo", "prefix": "TY", "ai": "Claude", "t7": "Tayarlo", "approve": "Content Video/Tayarlo Approve"},
]
B = {b["id"]: b for b in BRANDS}
STATUSES = [("idea", "Idea"), ("script", "Scripting"), ("shoot", "Shooting"), ("edit", "Editing"), ("review", "In review"),
            ("changes", "Needs changes"), ("approved", "Approved"), ("hq", "MLL HQ review"), ("scheduled", "Scheduled"),
            ("posted", "Posted"), ("done", "Completed")]
ST = dict(STATUSES)
STAGES = {"todo": ["idea", "script", "shoot"], "making": ["edit", "changes"], "review": ["review"],
          "ready": ["approved", "hq", "scheduled"], "live": ["posted", "done"]}
PLATFORMS = [
    ("reel", "Instagram Reels", ""), ("story", "Instagram Story", ""), ("carousel", "Instagram Carousel (post)", ""),
    ("tt_gz", "TikTok Main · @gearizo", "mll"), ("tt_my", "TikTok CN · @gearizomy", "mll"), ("tt_sg", "TikTok SG · @gearizo.sg", "mll"),
    ("tt_hf", "TikTok · Hofmann", "hofmann"), ("fb", "Facebook Page", ""), ("fbstory", "Facebook Story", ""),
    ("tiktok", "TikTok", ""), ("shop", "Shopee / Lazada", ""), ("shopee", "Shopee", ""), ("lazada", "Lazada", ""), ("web", "Website", ""),
]
PL = {p[0]: p[1] for p in PLATFORMS}
CODE = re.compile(r"^(GZ|HF|TY)[-_ ]?0*(\d{1,5})$", re.I)


class Stop(Exception):
    pass


# ---------- signing in as the AI account ----------

def _http(method, path, body=None, token=None, raw=False):
    h = {"apikey": ANON}
    if token:
        h["Authorization"] = "Bearer " + token
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(URL + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read()
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors="replace")[:300]
        raise Stop(f"the app said {e.code}: {msg}")
    except urllib.error.URLError as e:
        raise Stop(f"can't reach the app ({e.reason}). Is this Mac online?")
    return t if raw else (json.loads(t) if t else None)


def _save_session(s):
    tmp = SESSION + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump({"access_token": s["access_token"], "refresh_token": s["refresh_token"],
                   "expires_at": s.get("expires_at") or int(time.time()) + int(s.get("expires_in", 3600))}, f)
    os.replace(tmp, SESSION)


def _sign_in():
    try:
        c = json.load(open(CREDS))
    except FileNotFoundError:
        raise Stop("the AI account isn't set up on this Mac yet: ~/.gearizo-secrets/ai.json is missing. "
                   "Ask the owner to fill it in (the AI must not do this).")
    except ValueError:
        raise Stop("~/.gearizo-secrets/ai.json isn't valid JSON. Ask the owner to fix it.")
    email, pw = str(c.get("email") or "").strip(), str(c.get("password") or "")
    if not email or not pw:
        raise Stop("the AI account's email or password is empty in ~/.gearizo-secrets/ai.json. "
                   "Ask the owner to fill it in (the AI must not do this).")
    try:
        s = _http("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": pw})
    except Stop as e:
        raise Stop("couldn't sign in as the AI account: " + str(e) + ". Check the email and password in ai.json.")
    _save_session(s)
    return s["access_token"]


def token():
    try:
        s = json.load(open(SESSION))
    except (FileNotFoundError, ValueError):
        return _sign_in()
    if s.get("expires_at", 0) > time.time() + 120:
        return s["access_token"]
    try:
        s = _http("POST", "/auth/v1/token?grant_type=refresh_token", {"refresh_token": s.get("refresh_token", "")})
        _save_session(s)
        return s["access_token"]
    except Stop:
        return _sign_in()


_TOKEN = None


def auth():
    global _TOKEN
    if _TOKEN is None:
        _TOKEN = token()
        me = _http("POST", "/rest/v1/rpc/my_member", {}, _TOKEN) or []
        if not me:
            raise Stop("the AI account signed in but isn't on the team. Ask the owner to add it in Team as content.")
    return _TOKEN


def docs(col, item=None):
    q = "/rest/v1/docs?select=id,data&collection=eq." + urllib.parse.quote(col)
    if item:
        q += "&data->>item=eq." + urllib.parse.quote(item)
    return {r["id"]: r["data"] or {} for r in (_http("GET", q, token=auth()) or [])}


# ---------- reading ----------

def brand_of(it):
    c = str(it.get("code") or "").upper()
    for b in BRANDS:
        if c.startswith(b["prefix"]):
            return b["id"]
    return it.get("brand") if it.get("brand") in B else "mll"


def norm_code(s):
    m = CODE.match(str(s or "").strip())
    if not m:
        raise Stop(f"'{s}' isn't a project code. Codes look like GZ032 or HF001.")
    return m.group(1).upper() + m.group(2).zfill(3)


def when(ms):
    if not ms:
        return ""
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(ms / 1000))


def sec(s):
    s = int(s)
    return f"{s // 60}:{s % 60:02d}"


def names():
    return {k: v.get("name") or "?" for k, v in docs("profiles").items()}


def t7_folder(it):
    b = B[brand_of(it)]
    found = sorted(glob.glob(os.path.join(T7, b["t7"], it.get("code", "") + " *")))
    return found[0] if found else ""


def where(fb):
    if fb.get("img"):
        return f"image {fb['img']}"
    if isinstance(fb.get("t"), (int, float)):
        t2 = fb.get("t2")
        return sec(fb["t"]) + (f"–{sec(t2)}" if isinstance(t2, (int, float)) and t2 > fb["t"] else "")
    return "whole"


def load_item(code):
    code = norm_code(code)
    items = docs("items")
    hit = [(k, v) for k, v in items.items() if str(v.get("code") or "").upper() == code]
    if not hit:
        raise Stop(f"no project {code} in the app. Use `gz list` to see the codes.")
    return hit[0]


# ---------- commands ----------

def cmd_list(a):
    items = docs("items")
    versions = docs("versions")
    fbs = docs("feedback")
    want = None
    if a.status:
        want = set()
        for s in a.status.split(","):
            s = s.strip().lower()
            if s in STAGES:
                want.update(STAGES[s])
            elif s in ST:
                want.add(s)
            else:
                hit = [k for k, n in STATUSES if n.lower() == s]
                if not hit:
                    raise Stop(f"unknown status '{s}'. Use one of: {', '.join(ST)} or a stage: {', '.join(STAGES)}")
                want.update(hit)
    latest, openfb = {}, {}
    for v in versions.values():
        i = v.get("item")
        if v.get("n", 0) > latest.get(i, {}).get("n", 0):
            latest[i] = v
    for f in fbs.values():
        if not f.get("done"):
            openfb[f.get("item")] = openfb.get(f.get("item"), 0) + 1
    rows = []
    for k, it in items.items():
        st = it.get("status") or ""
        if a.brand and brand_of(it) != a.brand:
            continue
        if want is not None and st not in want:
            continue
        if want is None and not a.all and st in ("posted", "done"):
            continue
        if a.feedback and not openfb.get(k):
            continue
        v = latest.get(k) or {}
        rows.append({"code": it.get("code", ""), "brand": B[brand_of(it)]["name"], "status": st,
                     "title": it.get("title", ""), "type": it.get("type", ""), "latest": v.get("n", 0),
                     "latest_at": when(v.get("at")), "open_notes": openfb.get(k, 0), "due": it.get("due") or "",
                     "post_at": when(it.get("postAt"))})
    rows.sort(key=lambda r: (r["brand"], -int(re.sub(r"\D", "", r["code"]) or 0)))
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
        return
    if not rows:
        print("No projects match.")
        return
    print(f"{'CODE':<7} {'BRAND':<8} {'STATUS':<14} {'VER':<4} {'NOTES':<6} {'DUE / POST':<17} TITLE")
    for r in rows:
        dp = r["due"] or r["post_at"]
        print(f"{r['code']:<7} {r['brand']:<8} {ST.get(r['status'], r['status']):<14} "
              f"{('v' + str(r['latest'])) if r['latest'] else '-':<4} {r['open_notes'] or '':<6} {dp:<17} {r['title']}")
    print(f"\n{len(rows)} projects" + ("" if a.all or a.status else " (posted ones hidden: add --all)") +
          ". NOTES = review notes not done yet.")


def cmd_status(a):
    k, it = load_item(a.code)
    versions = sorted(docs("versions", k).values(), key=lambda v: v.get("n", 0))
    fbs = sorted(docs("feedback", k).values(), key=lambda f: (f.get("version", 0), f.get("t") or 0, f.get("at", 0)))
    who = names()
    b = B[brand_of(it)]
    folder = t7_folder(it)
    out = {
        "code": it.get("code"), "title": it.get("title"), "brand": b["name"], "team": it.get("team"),
        "status": it.get("status"), "type": it.get("type"), "series": it.get("series"),
        "platforms": [PL.get(p, p) for p in it.get("platforms") or []], "langs": it.get("langs") or [],
        "due": it.get("due") or "", "post_at": when(it.get("postAt")), "posted_at": when(it.get("postedAt")),
        "post_url": it.get("postUrl") or "", "sizes": it.get("sizes") or [], "size_note": it.get("sizeNote") or "",
        "notes": it.get("notes") or "", "caption": it.get("caption") or "",
        "approved": {"at": when(it.get("approvedAt")), "by": who.get(it.get("approvedBy"), "")} if it.get("approvedAt") else None,
        "changes_asked": {"at": when(it.get("changesAt")), "by": who.get(it.get("changesBy"), "")} if it.get("changesAt") else None,
        "submitted": {"v": it.get("submittedV"), "at": when(it.get("submittedAt")), "by": who.get(it.get("submittedBy"), "")} if it.get("submittedAt") else None,
        "ai": b["ai"], "t7_folder": folder,
        "versions": [{"n": v.get("n"), "at": when(v.get("at")), "by": who.get(v.get("by"), "?"), "file": v.get("link") or "",
                      "files": [f.get("link") or f.get("name") for f in v.get("files") or [] if isinstance(f, dict)],
                      "tiktok": (v.get("tt") or {}).get("link", ""), "note": v.get("note") or ""} for v in versions],
        "notes_open": [], "notes_done": 0,
    }
    for f in fbs:
        if f.get("done"):
            out["notes_done"] += 1
            continue
        out["notes_open"].append({"version": f.get("version"), "where": where(f), "text": f.get("text") or "",
                                  "files": [x.get("name") for x in f.get("files") or [] if isinstance(x, dict)],
                                  "by": who.get(f.get("by"), "?"), "at": when(f.get("at"))})
    if a.json:
        print(json.dumps(out, ensure_ascii=False, indent=1))
        return
    p = print
    p(f"{out['code']}  {out['title']}")
    p(f"Brand {out['brand']} (made by {out['ai']} by default) · {ST.get(out['status'], out['status'])} · {out['type']}"
      + (f" · series {out['series']}" if out["series"] else ""))
    if out["platforms"]:
        p("Platforms: " + ", ".join(out["platforms"]))
    if out["langs"]:
        p("Languages: " + ", ".join(out["langs"]))
    for label, key in (("Due", "due"), ("Post at", "post_at"), ("Posted", "posted_at"), ("Post link", "post_url"), ("Sizes", "size_note")):
        if out[key]:
            p(f"{label}: {out[key]}")
    if out["submitted"]:
        p(f"Sent for review: v{out['submitted']['v']} {out['submitted']['at']} by {out['submitted']['by']}")
    if out["changes_asked"]:
        p(f"Changes asked: {out['changes_asked']['at']} by {out['changes_asked']['by']}")
    if out["approved"]:
        p(f"Approved: {out['approved']['at']} by {out['approved']['by']}")
    p("T7 folder: " + (folder or f"none yet (new work goes in {T7}/{b['t7']}/{out['code']} <name>/; "
                                "older projects may still sit at the T7 root under the product name)"))
    p("")
    p(f"Versions ({len(out['versions'])}):" if out["versions"] else "Versions: none yet")
    for v in out["versions"]:
        p(f"  v{v['n']}  {v['at']}  by {v['by']}")
        if v["file"]:
            p(f"      {v['file']}")
        for x in v["files"][:12]:
            p(f"      {x}")
        if v["tiktok"]:
            p(f"      TikTok copy: {v['tiktok']}")
    p("")
    if out["notes_open"]:
        p(f"Review notes to do ({len(out['notes_open'])}):")
        for f in out["notes_open"]:
            extra = f"  [{len(f['files'])} attached: gz files {out['code']}]" if f["files"] else ""
            p(f"  v{f['version']} · {f['where']} · {f['by']} {f['at']}: {f['text'] or '(no text, see the attached file)'}{extra}")
    else:
        p("Review notes to do: none")
    if out["notes_done"]:
        p(f"({out['notes_done']} earlier notes are marked done)")
    if out["notes"]:
        p("\nScript / notes:\n" + out["notes"])
    if out["caption"]:
        p("\nCaption:\n" + out["caption"])


def cmd_files(a):
    k, it = load_item(a.code)
    fbs = sorted(docs("feedback", k).values(), key=lambda f: (f.get("version", 0), f.get("at", 0)))
    todo = [f for f in fbs if a.all or not f.get("done")]
    dest = os.path.abspath(os.path.expanduser(a.to)) if a.to else os.path.join(FILES_DIR, it.get("code", k))
    n = 0
    for f in todo:
        for x in f.get("files") or []:
            fid = str(x.get("id") or "") if isinstance(x, dict) else ""
            if not re.match(r"^[A-Za-z0-9_-]{8,64}$", fid):
                continue
            name = re.sub(r"[^\w.\- ]+", "_", str(x.get("name") or "file"))[:80]
            os.makedirs(dest, exist_ok=True)
            path = os.path.join(dest, f"v{f.get('version', 0)} {where(f).replace(':', '.')} {fid[:6]} {name}")
            if not os.path.exists(path):
                data = _http("GET", "/storage/v1/object/authenticated/media/" + fid, token=auth(), raw=True)
                with open(path, "wb") as fh:
                    fh.write(data)
            print(f"{path}\n    note: {f.get('text') or '(no text)'}")
            n += 1
    if not n:
        print("No attached files on " + ("its review notes." if a.all else "the review notes still to do (add --all for done ones)."))


def cmd_brands(a):
    items = docs("items")
    count = {b["id"]: 0 for b in BRANDS}
    for it in items.values():
        count[brand_of(it)] += 1
    out = []
    for b in BRANDS:
        out.append({"id": b["id"], "name": b["name"], "code_prefix": b["prefix"], "projects": count[b["id"]],
                    "ai": b["ai"], "t7_folder": f"{T7}/{b['t7']}/", "nas_approve": b["approve"],
                    "tiktok": [f"{p[0]} ({p[1]})" for p in PLATFORMS if p[2] == b["id"]]})
    shared = [f"{p[0]} ({p[1]})" for p in PLATFORMS if not p[2] and p[0] != "tiktok"]
    if a.json:
        print(json.dumps({"brands": out, "shared_platforms": shared}, ensure_ascii=False, indent=1))
        return
    for o in out:
        print(f"{o['name']}: codes {o['code_prefix']}001…, {o['projects']} projects, made by {o['ai']} by default")
        print(f"   T7: {o['t7_folder']}   NAS after approval: {o['nas_approve']}")
        print(f"   TikTok: {', '.join(o['tiktok'])}")
    print("Other platforms (any brand): " + ", ".join(shared))
    print("Hand-ins for both brands go to NAS Content Video/Checking, named with the code, e.g. 'GZ040 Title v2.mp4'.")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="gz", description="Tayarlo Studio for AI helpers (read-only for now).")
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("list", help="list projects")
    p.add_argument("--brand", choices=[b["id"] for b in BRANDS])
    p.add_argument("--status", "--stage", dest="status", help="status ids or stages, comma separated")
    p.add_argument("--feedback", action="store_true", help="only projects with review notes still to do")
    p.add_argument("--all", action="store_true", help="include posted projects")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("status", help="one project in detail")
    p.add_argument("code")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("files", help="save files attached to review notes")
    p.add_argument("code")
    p.add_argument("--to", help="folder to save into")
    p.add_argument("--all", action="store_true", help="also notes already marked done")
    p = sub.add_parser("brands", help="brands, codes and platforms")
    p.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if not a.cmd:
        ap.print_help()
        return 0
    try:
        {"list": cmd_list, "status": cmd_status, "files": cmd_files, "brands": cmd_brands}[a.cmd](a)
    except Stop as e:
        print("gz: " + str(e), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
