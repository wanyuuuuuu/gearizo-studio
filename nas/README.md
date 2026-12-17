# Gearizo NAS job

Runs every 3 minutes next to the "Marketing Content" NAS share and talks to Supabase.

- **sync** (`nas_sync.py` + `nas_preview.py`): a new video in `Content Video/Checking` gets a small preview,
  becomes a new version of its item (matched by the GZ code in the file name, else by title) and is sent for
  review. When an item is approved / scheduled / posted, its file moves from Checking to `MLL Approve` (Hofmann: `Hofmann Approve`).
  A picture (jpg/png/webp) in Checking whose name has an item's GZ code (or title), e.g. `GZ012 cover.jpg`, becomes
  that item's cover photo (JPEG, at most 1080x1920) and moves to `MLL Approve` (Hofmann: `Hofmann Approve`) with the video.
  14 days after a video is posted, its previews are deleted from Supabase storage (free plan: 1 GB);
  the final version's preview only when its full file is found on the NAS. NAS files are never touched.
- **autopost** (`autopost.py`): up to 23 h before a scheduled post, re-encodes the final file to what Meta
  accepts (H.264 High, 1920 px on the long edge, AAC 48 kHz, faststart -- phone and Final Cut exports are
  usually 4K HEVC in a QuickTime container, which Meta rejects without saying why) and uploads it to Instagram Reels
  (a container the server publishes at the exact minute) and to the Facebook Page (a Reel Meta schedules).
  If the item has a cover photo it goes along: Instagram `cover_url`, Facebook the video's preferred thumbnail
  (needs the pages_manage_engagement permission; without it the Reel still posts with Meta's own thumbnail).
  Status goes to the `postjobs` collection. Needs the Meta connection made in the app (Team > Social).
- **tiktok** (`tiktok.py`): a few minutes before a scheduled post, sends the same re-encoded video to the TikTok
  drafts of each connected account it is going to (TT Main @gearizo, TT CN @gearizomy, TT SG @gearizo.sg). TikTok
  notifies the account; you add the caption and post it there. Connect the accounts in the app (Team > Social) after
  running `supabase/tiktok.sql`. Runs whenever `"autopost"` is on.

Settings live in a private JSON file on the computer that runs the job (see `settings.py`,
`config.example.json`). Turn each part on or off with `"sync"` and `"autopost"`.
**Only one computer may have `"autopost": true`**, or posts could upload twice.

## On a Mac
1. Copy this folder somewhere (e.g. `~/gearizo-nas`), put the filled-in settings at `~/.gearizo-secrets/supabase.json`.
2. Install ffmpeg (needed only for `sync`).
3. Run `python3 nas_sync.py` every 3 minutes with launchd. macOS only lets an app read network drives, so wrap
   the command in a small app (Script Editor: `do shell script "python3 ~/gearizo-nas/nas_sync.py"`, save as
   Application) and point the LaunchAgent at it; approve the network-volume prompt once.
4. The NAS share must stay mounted at `/Volumes/Marketing Content`.
5. Updates arrive by themselves: `self_update.py` checks `main` on GitHub every 10 minutes, checks the Python
   compiles, and copies the job files in (log line `self-update: now at …` in `sync.log`). So a change to the job
   only needs to be pushed to `main`; nobody has to copy files on the Mac. Put a file named `NO_AUTO_UPDATE` next
   to `nas_sync.py` to stop it. (`speech.swift` / GearizoSpeech.app is still built by hand.)

## On the NAS (Docker): auto-posting that doesn't need the Mac
`post_job.py` runs only the posting part (autopost, tiktok, stats) every 3 minutes in a container on the NAS.
The Mac keeps everything else (Checking, previews, scripts, voice-overs, renders) with `"autopost": false`.
1. UGOS Pro > App Center > install **Docker**.
2. Make a private folder on the NAS, e.g. `docker/gearizo`. Put `gearizo.json` in it: a copy of the Mac's
   `~/.gearizo-secrets/supabase.json` with `"dataDir": "/config/data"`, `"ffmpeg": ""`, `"sync": false`,
   `"autopost": true` (keep `"nasRoot": "/Volumes/Marketing Content"`).
3. On the Mac, set `"autopost": false` in `~/.gearizo-secrets/supabase.json` **first**, so the two never post together.
4. Docker > Project > Create: paste `docker-compose.yml`, fix the two left-hand paths, start it.
   The first start installs ffmpeg and git and fetches the code from GitHub (a few minutes); after that it
   checks GitHub for a new version every hour by itself.
5. Logs: the container's log view, or `data/sync.log` in the private folder.

## Other pieces
- App: `index.html`, `app.js`, `runtime.js` (GitHub Pages). Server: `supabase/functions/notify/index.ts` (paste into
  Supabase > Edge Functions > notify > Code > Deploy). Database: `supabase/*.sql`.
