"""Keep this Mac's NAS job in step with GitHub, so changes pushed to main (by anyone with access to the repo)
reach the Mac without someone copying files by hand.

Every CHECK_SECONDS: fetch main into a clean clone next to the job (src/), and when it moved, check that every
Python file compiles, then copy the job's files in (helpers first, nas_sync.py last) and rebuild the small Swift
tools whose source changed. A failed check installs nothing and says why in sync.log.
Turn it off by creating a file named NO_AUTO_UPDATE next to nas_sync.py.
"""
import json, os, py_compile, shutil, subprocess, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
STATE = os.path.join(HERE, "self_update.json")
REPO = "https://github.com/wanyuuuuuu/gearizo-studio.git"
CHECK_SECONDS = 600
JOB_EXT = (".py", ".mjs", ".swift")
SKIP = {"post_job.py"}                      # runs on the NAS (Docker), not here
ROOT_FILES = ("gzscenes.js", "gzlayers.js")  # the app's drawing code, shared with the renderer
TOOLS = {"cutout.swift": "cutout", "pdfpages.swift": "pdfpages"}   # speech.swift is an app bundle: built by hand


def git(*a, timeout=120):
    return subprocess.run(["git", "-C", SRC] + list(a), capture_output=True, text=True, timeout=timeout)


def _state():
    try:
        return json.load(open(STATE))
    except Exception:
        return {}


def _save(st):
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(st, f)
    os.replace(tmp, STATE)


def _copy(src, dst):
    tmp = dst + ".new"
    shutil.copyfile(src, tmp)
    os.replace(tmp, dst)


def run(log):
    if os.path.exists(os.path.join(HERE, "NO_AUTO_UPDATE")) or os.path.isdir(os.path.join(HERE, "..", ".git")):
        return   # turned off, or running straight from a checkout of the repo
    st = _state()
    now = time.time()
    if now - st.get("checked", 0) < CHECK_SECONDS:
        return
    st["checked"] = now
    _save(st)
    if not os.path.isdir(os.path.join(SRC, ".git")):
        r = subprocess.run(["git", "clone", "--depth", "1", "--branch", "main", REPO, SRC], capture_output=True, text=True, timeout=300)
        if r.returncode:
            log("self-update: couldn't fetch the code from GitHub: " + (r.stderr or "")[-200:])
            return
    else:
        r = git("fetch", "--depth", "1", "origin", "main")
        if r.returncode:
            return   # offline for now; try again later
        git("reset", "--hard", "origin/main")
    head = git("rev-parse", "HEAD").stdout.strip()
    if not head or head == st.get("installed"):
        return
    nas = os.path.join(SRC, "nas")
    files = sorted(f for f in os.listdir(nas) if f.endswith(JOB_EXT) and f not in SKIP)
    # check before touching anything
    with tempfile.TemporaryDirectory() as tmp:
        for f in files:
            if f.endswith(".py"):
                try:
                    py_compile.compile(os.path.join(nas, f), cfile=os.path.join(tmp, f + "c"), doraise=True)
                except py_compile.PyCompileError as e:
                    if st.get("refused") != head:
                        log(f"self-update: not installing {head[:7]}, {f} has an error: {str(e)[-200:]}")
                        st["refused"] = head
                        _save(st)
                    return
    changed = []
    order = [f for f in files if f != "nas_sync.py"] + (["nas_sync.py"] if "nas_sync.py" in files else [])
    for f in order:
        src, dst = os.path.join(nas, f), os.path.join(HERE, f)
        if os.path.isfile(dst) and open(src, "rb").read() == open(dst, "rb").read():
            continue
        _copy(src, dst)
        changed.append(f)
    for f in ROOT_FILES:
        src, dst = os.path.join(SRC, f), os.path.join(HERE, f)
        if os.path.isfile(src) and not (os.path.isfile(dst) and open(src, "rb").read() == open(dst, "rb").read()):
            _copy(src, dst)
            changed.append(f)
    for swift, binary in TOOLS.items():
        if swift in changed:
            r = subprocess.run(["swiftc", "-O", os.path.join(HERE, swift), "-o", os.path.join(HERE, binary)],
                               capture_output=True, text=True, timeout=600)
            if r.returncode:
                log(f"self-update: couldn't build {binary}: " + (r.stderr or "")[-200:])
    subject = git("log", "-1", "--format=%an: %s").stdout.strip()[:160]
    st["installed"], st["at"] = head, now
    st.pop("refused", None)
    _save(st)
    log(f"self-update: now at {head[:7]} ({subject})" + (f"; updated {', '.join(changed)}" if changed else ""))
