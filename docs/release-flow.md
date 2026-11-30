# Release flow: dev first, then production

| Branch | Site | Who it's for |
| --- | --- | --- |
| `dev` | https://snipefight.com/dev/ (Cloudflare Access login, dev tools on) | yusef tests here |
| `main` | https://snipefight.com/ | players |

1. **Feature PRs target `dev`.** The "Checks" workflow runs tests and both builds on the PR. Once green, merge right away.
2. Merging into `dev` re-runs Checks on `dev`; when that passes, "Deploy to GitHub Pages" publishes it at `/dev/` (about 2 minutes).
3. **Promote to production only on yusef's explicit OK:** open a PR `dev` → `main`, merge it (merge commit, not squash, so the branches stay in sync). That deploys `/`.
4. Hotfix straight to `main` only if yusef asks; then merge `main` back into `dev`.

Every Pages run builds both sites from the latest `main` and `dev`, so deploying one never rolls back the other.
If `dev` fails to build, `/dev/` falls back to main's dev build and the run shows a warning.

## Telling them apart

The dev site has a yellow tag at the top centre: **DEV BUILD · dev a1b2c3d · Nov 30 19:50 UTC** (branch, commit, commit time).
The browser tab says "Snipefight (dev)". Production has no tag.
Compare the commit with the `dev` branch on GitHub to confirm you have the latest deploy (hard refresh if not).
