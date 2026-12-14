# Deploy log — style-lore.com

What actually went up, when, and which commit it came from. `DEPLOY-GODADDY.md`
is the how-to; this is the record.

**The archive is this repository.** Every deployed file is a committed, pushed
blob — not a copy sitting in a folder somewhere. To get the exact bytes that
were live on any date below:

```
git show <commit>:web/index.html > index.html
md5sum index.html        # must match the hash in the row
```

A loose copy in Downloads or on a desktop is not a backup. It can be edited,
it can be lost with the machine, and — the real risk — someone can upload the
wrong one. (There was a July `index.html` loose in Downloads on deploy day,
768 KB smaller than the current build and one mis-click away from going live.)

| Date | Commit | File | Bytes | md5 | What shipped |
|---|---|---|---|---|---|
| 2026-12-13 | `0f5249f` | `web/index.html` | 778,137 | `149bf1c5c725f9c8c4263ed29d58664c` | Seven commits in one upload: the result screen drops percentage breakdowns and gains the type guide (`fce01ad`); the quiz leads with three style-language openers (`a12b492`); questions 1–12 reworded one at a time and part one cut to eight (`d6c68ec`, `269d7c9`); the colour quiz becomes photo-only (`aaed409`); Home simplified to the result plus Today's outfit, with closet seeding (`757c7f5`); Style-ME rebuilt around Lorey and one photo (`0f5249f`). |
| 2026-12-14 | `c7a53ed` | 10 files, via cPanel Git | — | — | First git deploy. Profile reachable again from the top bar (`3b61e20`); the "You're a <type>" hero gone from Home (`bff16e3`); account-level hide so a whole account can be switched off everywhere at once, with the Accounts tab in admin.html (`c7a53ed`). |

## How to deploy: cPanel Git, not File Manager

`.cpanel.yml` in this repo already copies `index.html`, `admin.html`,
`api/`, `includes/` and everything else to `public_html`, and the GitHub
remote is live. So a deploy is:

1. Push to `origin/main`.
2. cPanel -> **Git Version Control** -> **Manage** -> **Update from Remote**.
3. **Deploy HEAD Commit**.

**Do not upload files by hand.** It was done that way on 2026-12-13 because
nobody checked whether `.cpanel.yml` existed. It is slower, it deploys one
file at a time when a change touches ten, and the Downloads folder had a
five-month-old `index.html` in it the whole time, one mis-click from
production. Git deploys every changed file together or not at all.

## Verifying a deploy

Do **not** take an HTTP 200 as proof. The old file returns 200 too. Check the
byte count in cPanel's File Manager against the row above, then open the site
and confirm the new behaviour actually renders.

Fetching the live file from a datacenter IP is unreliable — the host's bot
protection serves a ~7 KB "One moment, please..." challenge page after a couple
of requests, which is easy to mistake for a broken deploy. Verify in a real
browser.

### What was checked on 2026-12-13

Walked the live site end to end: quiz opens on the style-language opener and
reads "1 of 3"; body questions read "1 of 8"; the result screen shows no
percentages and carries the guide sections; Home shows the hero, Today's outfit
with 15 starter chips, and nothing else — no checklist, no Premium card, no
"Jump in" grid; choosing womenswear filters the chips to 12; seeding writes real
closet rows that appear in the Closet tab with price and remove controls, and
the outfit card flips to its partial-closet nudge; Style-ME shows Lorey at the
top over one photo frame with no description textarea; the colour screen is one
photo and one button.

## Still pending after this deploy

The iOS and Android apps bundle their own copy of `index.html`
(`mobile/www/index.html`, mirrored at `305e1b6`). **A web deploy can never change
an installed app** — everything above reaches app users only after a new build
is cut and shipped through the stores.
