# Big media files (Git LFS)

The menu reels (`public/reel/**/*.mp4`) are stored with [Git LFS](https://git-lfs.com), not in git
itself. Every re-recorded set used to add ~45 MB to every clone; by 2026-12-02 old reel versions were
158 MB of a 207 MB history.

- **Setup, once per machine:** install Git LFS (`git lfs install`). Git for Windows already includes it.
  Clones and pulls then fetch the clips by themselves. Without LFS, the files are small text pointers and
  the menu shows its poster image instead of video. The game itself is unaffected.
- **Re-recording reels** (`tools/record-menu-reel.cjs`): commit the new mp4s as usual. `.gitattributes`
  sends them to LFS.
- **Deploys** (`.github/workflows/pages.yml`): checkouts skip LFS files; one LFS store is cached
  between runs and `git lfs pull` fills it, so a deploy downloads only clips that changed. GitHub's free
  LFS quota is 1 GB storage and 1 GB download a month, so re-record sparingly.
