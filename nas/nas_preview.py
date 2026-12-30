#!/usr/bin/env python3
"""Gearizo content studio: find new videos in the NAS item folders and make small previews.

Folders on the NAS share "Marketing Content":
  Content Video/Checking  finished versions waiting for marketing (any file name); a folder named with a
                          GZ code that holds pictures and no video is a picture set (one version)
  Content Video/MLL Approve      final, approved MLL files (moved here after approval)
  Content Video/Hofmann Approve  the same for Hofmann (and Content Video/Tayarlo Approve for Tayarlo)

Commands (all print JSON):
  check                 -> reads [{"id","title","status","code"}] on stdin;
                           {"mounted", "new":[{path,name,size,mtime,item}]}  item = matched id or null
  preview <video path>  -> {"out","size","duration","trimmed"}
  mark <video path>     -> records the file as processed (same size+mtime is skipped later, even if renamed)
  move <video path> [size mtime]
                        -> moves a file from Checking into approve: {"from","to"}; if the path is gone
                           (file renamed), finds the file in Checking by its size and mtime
"""
import hashlib, json, os, re, shutil, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import settings as S  # noqa: E402

ROOT = S.NAS_ROOT
STUDIO = os.path.join(ROOT, "Gearizo", "Content Studio")   # old per-item layout, no longer used
CHECKING = os.path.join(ROOT, "Content Video", "Checking")
APPROVE = os.path.join(ROOT, "Content Video", "MLL Approve")
OLD_APPROVE = os.path.join(ROOT, "Content Video", "approve")    # its name until 2026-12; nas_sync moves it once
BRAND_APPROVE = {"hofmann": os.path.join(ROOT, "Content Video", "Hofmann Approve"),
                 "tayarlo": os.path.join(ROOT, "Content Video", "Tayarlo Approve")}
# Brands: everything is dropped in the shared Checking / 口播; approved files and projects are kept per brand.
BRAND_DIRS = {"hofmann": os.path.join(ROOT, "Content Video", "Hofmann"),
              "tayarlo": os.path.join(ROOT, "Content Video", "Tayarlo")}
PREFIX = {"GZ": "mll", "HF": "hofmann", "TY": "tayarlo"}   # code prefix -> brand


def brand_of(brand=None, code=None):
    """The code decides (GZ… = MLL, HF… = Hofmann, TY… = Tayarlo), so a file can never land in another brand's
    folder; the item's brand counts only when it has no code yet."""
    c = str(code or "").upper()
    for p, b in PREFIX.items():
        if c.startswith(p):
            return b
    return brand or "mll"


def approve_dir(brand=None, code=None):
    return BRAND_APPROVE.get(brand_of(brand, code), APPROVE)


def projects_rel(brand=None, code=None):
    """Projects folder relative to the share root."""
    b = brand_of(brand, code)
    return os.path.join(os.path.relpath(BRAND_DIRS[b], ROOT), "Projects") if b in BRAND_DIRS else os.path.join("Content Video", "Projects")
HOME = S.DATA
STATE = os.path.join(HOME, "processed.json")
PREV = os.path.join(HOME, "previews")
FFMPEG = S.FFMPEG
VIDEO_EXT = (".mp4", ".mov", ".m4v")
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp")   # cover photos
COVER_SETTLE_SECONDS = 60
COVER_LIMIT_BYTES = int(7.5 * 1024 * 1024)       # Instagram takes JPEG covers up to 8 MB
SETTLE_SECONDS = 180          # skip files still being copied/exported
SET_SETTLE_SECONDS = 120      # a picture folder is taken once nothing in it changed for this long
LIMIT_BYTES = int(19.5 * 1024 * 1024)
MAX_SECONDS = 480             # previews cover at most the first 8 minutes
CODE_RE = re.compile(r"\[([a-z0-9]{5})\]\s*$", re.I)


def out(obj):
    print(json.dumps(obj, ensure_ascii=False))


def code_for(item_id):
    return item_id[-5:].lower()


def safe_title(title):
    t = re.sub(r'[/\\:*?"<>|]+', "-", str(title or "Untitled"))
    t = re.sub(r"\s+", " ", t).strip()[:60].rstrip(". ")
    return t or "Untitled"


def load_state():
    try:
        with open(STATE) as f:
            return json.load(f)
    except Exception:
        return {}


def key(path, st):
    # size + modified time identify a file even after it is renamed inside the share
    return "%d|%d" % (st.st_size, int(st.st_mtime))


def seen_keys(state):
    out_ = set()
    for k in state:  # older entries were "path|size|mtime"
        parts = k.rsplit("|", 2)
        out_.add(k if len(parts) < 3 else parts[1] + "|" + parts[2])
    return out_


def item_dirs():
    found = {}
    if not os.path.isdir(STUDIO):
        return found
    for name in os.listdir(STUDIO):
        full = os.path.join(STUDIO, name)
        m = CODE_RE.search(name)
        if m and os.path.isdir(full):
            found[m.group(1).lower()] = full
    return found


def norm(t):
    return " " + re.sub(r"[^0-9a-z\u00c0-\uffff]+", " ", str(t).lower()).strip() + " "


CODE_IN_NAME = re.compile(r"(?<![a-z0-9])(gz|hf|ty)[-_ ]?0*(\d{1,5})(?![0-9])", re.I)   # GZ = MLL, HF = Hofmann, TY = Tayarlo


def code_num(code):
    """('GZ', 7) for GZ007, ('HF', 3) for HF003, ('TY', 2) for TY002."""
    m = re.fullmatch(r"(GZ|HF|TY)0*(\d{1,5})", str(code or ""), re.I)
    return (m.group(1).upper(), int(m.group(2))) if m else None


def match_item(filename, items):
    """Item code in the file name (GZ007, gz-7, GZ_007) wins. Otherwise the item whose title appears
    in the file name; longest title wins; ties prefer the one not yet posted."""
    m = CODE_IN_NAME.search(os.path.splitext(filename)[0])
    if m:
        hits = [it for it in items if code_num(it.get("code")) == (m.group(1).upper(), int(m.group(2)))]
        if len(hits) == 1:
            return hits[0]["id"]
    stem = norm(os.path.splitext(filename)[0])
    hits = [it for it in items if len(norm(it.get("title", "")).strip()) >= 3 and norm(it["title"]) in stem]
    if not hits:
        return None
    best = max(len(norm(h["title"])) for h in hits)
    hits = [h for h in hits if len(norm(h["title"])) == best]
    if len(hits) > 1:
        hits = [h for h in hits if h.get("status") not in ("posted", "done")]
    return hits[0]["id"] if len(hits) == 1 else None


def find_new(items):
    state, now, new = load_state(), time.time(), []
    seen = seen_keys(state)
    if os.path.isdir(CHECKING):
        for dirpath, dirnames, files in os.walk(CHECKING):
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            for fn in files:
                if fn.startswith(".") or not fn.lower().endswith(VIDEO_EXT):
                    continue
                p = os.path.join(dirpath, fn)
                try:
                    st = os.stat(p)
                except OSError:
                    continue
                if st.st_size == 0 or now - st.st_mtime < SETTLE_SECONDS or key(p, st) in seen:
                    continue
                new.append({"path": p, "name": fn, "size": st.st_size, "mtime": int(st.st_mtime), "item": match_item(fn, items)})
    new.sort(key=lambda x: x["mtime"])
    return new


def _natural(name):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def set_dirs():
    """Picture sets: folders inside Checking whose name has a GZ code and that hold pictures but no video.
    Returns {folder path: [picture file names in natural order]}."""
    found = {}
    if not os.path.isdir(CHECKING):
        return found
    for dirpath, dirnames, files in os.walk(CHECKING):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        if dirpath == CHECKING or not CODE_IN_NAME.search(os.path.basename(dirpath)):
            continue
        files = [f for f in files if not f.startswith(".")]
        pics = sorted((f for f in files if f.lower().endswith(IMAGE_EXT)), key=lambda f: _natural(os.path.splitext(f)[0]))
        if pics and not any(f.lower().endswith(VIDEO_EXT) for f in files):
            found[dirpath] = pics
    return found


def find_new_sets(items):
    """Picture folders not taken yet (the folder name, file names, sizes and times identify a set, so adding,
    changing or renaming makes it new again), once nothing in them changed for SET_SETTLE_SECONDS."""
    state, now, new = load_state(), time.time(), []
    for d, pics in set_dirs().items():
        try:
            sts = [os.stat(os.path.join(d, f)) for f in pics]
        except OSError:
            continue
        if now - max(st.st_mtime for st in sts) < SET_SETTLE_SECONDS:
            continue
        sig = os.path.basename(d) + "\n" + "\n".join("%s:%d:%d" % (f, st.st_size, int(st.st_mtime)) for f, st in zip(pics, sts))
        k = "set|" + hashlib.sha1(sig.encode()).hexdigest()[:20]
        if k in state:
            continue
        name = os.path.basename(d)
        new.append({"path": d, "name": name, "key": k, "item": match_item(name + ".set", items),
                    "size": sum(st.st_size for st in sts), "mtime": int(max(st.st_mtime for st in sts)),
                    "pics": [{"path": os.path.join(d, f), "name": f, "size": st.st_size} for f, st in zip(pics, sts)]})
    new.sort(key=lambda x: x["mtime"])
    return new


def find_new_pdfs(items):
    """PDFs in Checking whose name has a GZ code, not taken yet (name, size and time identify one, so a changed
    or renamed PDF counts as new), once untouched for SET_SETTLE_SECONDS."""
    state, now, new = load_state(), time.time(), []
    if not os.path.isdir(CHECKING):
        return new
    for dirpath, dirnames, files in os.walk(CHECKING):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for fn in files:
            if fn.startswith(".") or not fn.lower().endswith(".pdf") or not CODE_IN_NAME.search(fn):
                continue
            p = os.path.join(dirpath, fn)
            try:
                st = os.stat(p)
            except OSError:
                continue
            if st.st_size == 0 or now - st.st_mtime < SET_SETTLE_SECONDS:
                continue
            k = "pdf|%s|%d|%d" % (fn, st.st_size, int(st.st_mtime))
            if k in state:
                continue
            new.append({"path": p, "name": fn, "key": k, "size": st.st_size, "mtime": int(st.st_mtime), "item": match_item(fn, items)})
    new.sort(key=lambda x: x["mtime"])
    return new


def mark_key(k):
    state = load_state()
    state[k] = int(time.time())
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(state, f)
    os.replace(tmp, STATE)


VNUM = re.compile(r"(?<![a-z0-9])v(\d{1,3})(?![0-9])", re.I)


def find_new_design_pics(items):
    """Loose pictures in Checking for a design item (not in a picture folder): they are the design itself, not a
    cover. Pictures of one item with the same vN in their names ('GZ016 ME6701 v3.png', 'GZ016 ME6701 v3 2.png')
    make one group = one version. A group is taken once nothing in it changed for SET_SETTLE_SECONDS; its key
    covers names, sizes and times, so changing it later makes the next version."""
    state, now = load_state(), time.time()
    design = {it["id"] for it in items if it.get("type") == "design"}
    sets, groups = set_dirs(), {}
    if not os.path.isdir(CHECKING) or not design:
        return []
    for dirpath, dirnames, files in os.walk(CHECKING):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        if dirpath in sets:
            continue
        for fn in files:
            if fn.startswith(".") or not fn.lower().endswith(IMAGE_EXT):
                continue
            iid = match_item(fn, items)
            if iid not in design:
                continue
            p = os.path.join(dirpath, fn)
            try:
                st = os.stat(p)
            except OSError:
                continue
            if st.st_size == 0:
                continue
            v = VNUM.findall(os.path.splitext(fn)[0])
            groups.setdefault((iid, v[-1] if v else ""), []).append((fn, p, st))
    new = []
    for (iid, vn), fs in groups.items():
        fs.sort(key=lambda x: _natural(os.path.splitext(x[0])[0]))   # 'v3' before 'v3 2'
        last = max(st.st_mtime for _, _, st in fs)
        if now - last < SET_SETTLE_SECONDS:
            continue
        sig = iid + "|" + vn + "\n" + "\n".join("%s:%d:%d" % (fn, st.st_size, int(st.st_mtime)) for fn, _, st in fs)
        k = "dpic|" + hashlib.sha1(sig.encode()).hexdigest()[:20]
        if k in state:
            continue
        new.append({"item": iid, "vn": vn, "key": k, "mtime": int(last), "size": sum(st.st_size for _, _, st in fs),
                    "pics": [{"path": p, "name": fn, "size": st.st_size, "mtime": int(st.st_mtime)} for fn, p, st in fs]})
    new.sort(key=lambda x: x["mtime"])
    return new


def find_new_covers(items):
    """Cover photos dropped in Checking: pictures not seen before, matched to an item like videos are.
    Pictures inside a picture-set folder are not covers."""
    state, now, new = load_state(), time.time(), []
    seen = seen_keys(state)
    sets = set_dirs()
    if os.path.isdir(CHECKING):
        for dirpath, dirnames, files in os.walk(CHECKING):
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            if dirpath in sets:
                continue
            for fn in files:
                if fn.startswith(".") or not fn.lower().endswith(IMAGE_EXT):
                    continue
                p = os.path.join(dirpath, fn)
                try:
                    st = os.stat(p)
                except OSError:
                    continue
                if st.st_size == 0 or now - st.st_mtime < COVER_SETTLE_SECONDS or key(p, st) in seen:
                    continue
                iid = match_item(fn, items)
                if iid and any(it["id"] == iid and it.get("type") == "design" for it in items):
                    continue   # a design's own pictures (find_new_design_pics), not a cover
                new.append({"path": p, "name": fn, "size": st.st_size, "mtime": int(st.st_mtime), "item": iid})
    new.sort(key=lambda x: x["mtime"])
    return new


def to_cover_jpeg(src, dst):
    """A JPEG copy of a picture, at most 1080x1920 and under Instagram's 8 MB limit. Returns dst or raises."""
    for q in (3, 6, 10):
        subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-frames:v", "1",
                        "-vf", "scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease,format=yuvj420p",
                        "-q:v", str(q), dst], check=True, capture_output=True, timeout=120)
        if os.path.getsize(dst) <= COVER_LIMIT_BYTES:
            return dst
    os.remove(dst)
    raise ValueError("cover picture too large even after compressing")


def make_cover(src):
    os.makedirs(PREV, exist_ok=True)
    dst = os.path.join(PREV, "cover-%d.jpg" % int(time.time() * 1000))
    try:
        to_cover_jpeg(src, dst)
    except Exception as e:
        return {"error": str(e)[:200]}
    return {"out": dst, "size": os.path.getsize(dst)}


def cmd_check():
    mounted = os.path.isdir(ROOT) and os.path.ismount(ROOT)
    if not mounted:
        return out({"mounted": False, "new": []})
    try:
        items = json.load(sys.stdin)
    except Exception:
        items = []
    state, now, new = load_state(), time.time(), []
    seen = seen_keys(state)
    if os.path.isdir(CHECKING):
        for dirpath, dirnames, files in os.walk(CHECKING):
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            for fn in files:
                if fn.startswith(".") or not fn.lower().endswith(VIDEO_EXT):
                    continue
                p = os.path.join(dirpath, fn)
                try:
                    st = os.stat(p)
                except OSError:
                    continue
                if st.st_size == 0 or now - st.st_mtime < SETTLE_SECONDS or key(p, st) in seen:
                    continue
                new.append({"path": p, "name": fn, "size": st.st_size, "mtime": int(st.st_mtime),
                            "item": match_item(fn, items)})
    new.sort(key=lambda x: x["mtime"])
    out({"mounted": True, "new": new})


def cmd_mkfolders():
    if not os.path.ismount(ROOT):
        return out({"mounted": False, "created": []})
    items = json.load(sys.stdin)
    os.makedirs(STUDIO, exist_ok=True)
    have, created = item_dirs(), []
    for it in items:
        c = code_for(it["id"])
        if c in have:
            continue
        path = os.path.join(STUDIO, "%s [%s]" % (safe_title(it.get("title")), c))
        os.makedirs(path, exist_ok=True)
        created.append(path)
    out({"mounted": True, "created": created})


def probe(path):
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", path], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)
    dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 60.0
    v = re.search(r"Video: .*?, (\d{2,5})x(\d{2,5})", r.stderr)
    w, h = (int(v.group(1)), int(v.group(2))) if v else (1080, 1920)
    vline = next((l for l in r.stderr.splitlines() if "Video:" in l), "")
    hdr = ("arib-std-b67" in vline) or ("smpte2084" in vline)
    return dur, w, h, ("Audio:" in r.stderr), hdr


def encode(src, dst, dur, box, kbps, audio, hdr):
    vf = "scale=%d:%d:force_original_aspect_ratio=decrease:force_divisible_by=2" % (box, box)
    if hdr:  # iPhone HLG / HDR10 -> normal (SDR) colours so it looks right in any browser
        vf += (",zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
               "tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv")
    vf += ",format=yuv420p"
    cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-t", str(dur),
           "-map", "0:v:0", "-vf", vf, "-c:v", "libx264", "-preset", "veryfast",
           "-b:v", "%dk" % kbps, "-maxrate", "%dk" % int(kbps * 1.3), "-bufsize", "%dk" % (kbps * 2)]
    cmd += ["-map", "0:a:0?", "-c:a", "aac", "-b:a", "96k", "-ac", "2"] if audio else ["-an"]
    cmd += ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            "-movflags", "+faststart", dst]
    subprocess.run(cmd, check=True)


def cmd_preview(src):
    r = make_preview(src)
    out(r)
    if "error" in r:
        sys.exit(1)


def make_preview(src):
    os.makedirs(PREV, exist_ok=True)
    dur, w, h, audio, hdr = probe(src)
    trimmed = dur > MAX_SECONDS
    dur = min(dur, MAX_SECONDS) or 1
    box = min(960, max(w, h))
    kbps = int(18.0 * 8 * 1024 * 1024 / 1000 / dur) - (96 if audio else 0)
    kbps = max(250, min(2200, int(kbps * 0.95)))
    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", os.path.splitext(os.path.basename(src))[0])[:40]
    dst = os.path.join(PREV, "%s-%d.mp4" % (stem, int(time.time())))
    for _ in range(3):
        encode(src, dst, dur, box, kbps, audio, hdr)
        size = os.path.getsize(dst)
        if size <= LIMIT_BYTES:
            return {"out": dst, "size": size, "duration": round(dur, 1), "trimmed": trimmed}
        kbps = max(150, int(kbps * 0.7))
        box = max(540, int(box * 0.85) // 2 * 2)
    os.remove(dst)
    return {"error": "preview_too_large"}


def find_in_checking(size, mtime):
    for dirpath, dirnames, files in os.walk(CHECKING):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for fn in files:
            p = os.path.join(dirpath, fn)
            try:
                st = os.stat(p)
            except OSError:
                continue
            if not fn.startswith(".") and st.st_size == size and int(st.st_mtime) == mtime:
                return p
    return None


def cmd_move(path, size=None, mtime=None):
    r = do_move(path, size, mtime)
    out(r)
    if "error" in r:
        sys.exit(1)


def do_move(path, size=None, mtime=None, dest=None):
    APPROVE = dest or globals()["APPROVE"]   # the item's brand's approve folder
    if not os.path.isfile(path) and size and mtime:
        path = find_in_checking(int(size), int(mtime)) or path
    src = os.path.realpath(path)
    if not src.startswith(os.path.realpath(CHECKING) + os.sep) or not (os.path.isfile(src) or os.path.isdir(src)):
        return {"error": "not_in_checking", "from": path}
    os.makedirs(APPROVE, exist_ok=True)
    if os.path.isdir(src):   # a picture set moves as a whole folder
        base, i = os.path.basename(src), 2
        dst = os.path.join(APPROVE, base)
        while os.path.exists(dst):
            dst, i = os.path.join(APPROVE, "%s (%d)" % (base, i)), i + 1
        try:
            os.rename(src, dst)
        except OSError:
            tmp = dst + ".part"
            shutil.copytree(src, tmp)
            os.rename(tmp, dst)
            try:
                shutil.rmtree(src)
            except OSError:
                return {"from": path, "to": dst, "original_left": True}
        return {"from": path, "to": dst}
    base, ext = os.path.splitext(os.path.basename(src))
    dst, i = os.path.join(APPROVE, base + ext), 2
    while os.path.exists(dst):
        dst, i = os.path.join(APPROVE, "%s (%d)%s" % (base, i, ext)), i + 1
    try:
        os.rename(src, dst)
    except OSError:
        # Some files carry a protected macOS tag (com.apple.macl) that this NAS refuses to rename.
        # Copy the data instead, check it arrived whole, then remove the original from Checking.
        tmp = dst + ".part"
        shutil.copyfile(src, tmp)
        if os.path.getsize(tmp) != os.path.getsize(src):
            os.remove(tmp)
            raise
        os.rename(tmp, dst)
        try:
            os.remove(src)
        except OSError:
            return {"from": path, "to": dst, "original_left": True}
    return {"from": path, "to": dst}


def cmd_mark(path):
    do_mark(path)
    out({"marked": path})


def do_mark(path):
    state = load_state()
    st = os.stat(path)
    state[key(path, st)] = int(time.time())
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(state, f)
    os.replace(tmp, STATE)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a == ["check"]:
        cmd_check()
    elif a == ["mkfolders"]:
        cmd_mkfolders()
    elif len(a) == 2 and a[0] == "preview":
        cmd_preview(a[1])
    elif len(a) == 2 and a[0] == "mark":
        cmd_mark(a[1])
    elif len(a) in (2, 4) and a[0] == "move":
        cmd_move(*a[1:])
    else:
        print(__doc__)
        sys.exit(2)
