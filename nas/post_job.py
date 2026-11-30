#!/usr/bin/env python3
"""Auto-posting on its own, for the always-on NAS (Docker, see docker-compose.yml).

Runs the posting part of nas_sync.py every few minutes: Instagram Reels / Carousel, Facebook Page and Story,
TikTok drafts and the numbers of posted videos. The NAS is always on and holds the videos itself, so posts
no longer depend on someone's Mac being awake, and nothing is read over the network share.

The rest of nas_sync (new files in Checking, previews, moving approved files, scripts, voice-overs, renders)
needs the Mac's own tools and stays on the Mac. Split the two with the settings file on each machine:
  NAS:  "autopost": true,  "sync": false
  Mac:  "autopost": false  (sync as before)
Never leave "autopost" on in both places, or a post could upload twice.
"""
import fcntl, json, os, sys, time, traceback, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import settings as S  # noqa: E402
import nas_sync as N  # noqa: E402  (its Supabase helpers and log)
import autopost  # noqa: E402
import tiktok  # noqa: E402
import gz_stats  # noqa: E402


def run():
    lock = open(os.path.join(S.DATA, ".post.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return  # the previous run is still uploading
    status = {"at": time.strftime("%Y-%m-%d %H:%M:%S"), "role": "post", "autopost": S.AUTOPOST,
              "nas_mounted": os.path.ismount(S.NAS_ROOT) or os.path.isdir(os.path.join(S.NAS_ROOT, "Content Video"))}
    with open(os.path.join(S.DATA, "status-post.json"), "w") as f:
        json.dump(status, f)
    if not S.AUTOPOST:
        N.log("post_job: \"autopost\" is off in the settings, nothing to do")
        return
    # Videos added in the app (from a phone) don't need the NAS, so posting goes on even if the share is missing;
    # autopost reports a NAS video it can't find on the item itself.
    try:
        items, versions = N.docs("items"), N.docs("versions")
    except (urllib.error.URLError, OSError) as e:
        N.log("post_job: couldn't reach Supabase (%s); trying again next run" % getattr(e, "reason", e))
        return
    for name, step in (
        ("autopost", lambda: autopost.run(N.api, N.docs, N.put, N.log, items, versions)),
        ("tiktok", lambda: tiktok.run(N.api, N.docs, N.put, N.merge, N.log, items, N.docs("versions"))),
        ("stats", lambda: gz_stats.run(N.api, N.docs, N.put, N.log, items)),
    ):
        try:
            step()
        except Exception:
            N.log(name + " ERROR " + traceback.format_exc().strip().replace("\n", " | "))


if __name__ == "__main__":
    try:
        run()
    except Exception:
        N.log("post_job ERROR " + traceback.format_exc().strip().replace("\n", " | "))
        sys.exit(1)
