import { accuracy, kd, loadCareer, recordText, rivalOf, type Career, type MatchSummary } from '../career';
import { PALETTE } from '../colors';
import { skinName } from '../skins';
import { nextUnlock, unlockedBetween } from '../unlocks';
import { escapeHtml } from '../net/names';
import { canShareFile, careerCard, copyImage, download, matchCard, shareFile, type CardWho } from '../replay/card';
import { siteUrl } from '../replay/brand';
import { pickHighlights } from '../replay/highlights';
import { EncoderStalled, makeReel, reelSupported, type Reel } from '../replay/reel';
import type { MatchRecording } from '../replay/recorder';

export interface PostMatchJob {
  rec: MatchRecording;
  me: number;
  names: string[];
  light: boolean; // phone or tablet: a lighter reel
  summary: MatchSummary;
  career: Career | null; // null: career stats are off (production, until sign-in)
  who: CardWho;
}

const stamp = () => new Date().toISOString().slice(0, 10);

/**
 * The end-of-match panel on the final results card: the highlight reel (made in the background, then
 * playing on a loop), Share clip / Download, the share card, and your career line. Its element stays the
 * same while the card re-renders around it (hud.ts puts it back in).
 */
export class PostMatchPanel {
  readonly root = document.createElement('div');
  private job: PostMatchJob | null = null;
  private reel: Reel | null = null;
  private reelUrl = '';
  private abort: AbortController | null = null;
  private card: Blob | null = null;
  private status: 'making' | 'ready' | 'none' | 'unsupported' | 'error' = 'making';
  private progress = 0;
  private hint = '';

  constructor() {
    this.root.className = 'pm';
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-pm]');
      if (b) void this.act(b.dataset.pm!);
    });
  }

  /** A new match's results: record shown, reel started. */
  start(job: PostMatchJob) {
    this.reset();
    this.job = job;
    this.status = reelSupported() ? 'making' : 'unsupported';
    this.draw();
    if (this.status === 'unsupported') return;
    const tickRate = job.rec.config.tickRate;
    const clips = pickHighlights(job.rec.kills, tickRate, { endFrame: job.rec.endFrame, maxSeconds: job.light ? 22 : 30, maxClips: job.light ? 5 : 7 });
    if (!clips.length) { this.status = 'none'; this.draw(); return; }
    const abort = this.abort = new AbortController();
    const need = Math.max(...clips.map((c) => c.end)) + 1;
    void (async () => {
      // The last clip runs past the win: wait (a few seconds at most) for those frames to be recorded.
      for (let waited = 0; job.rec.recordedTo < need && waited < 8000; waited += 100) await new Promise((r) => setTimeout(r, 100));
      if (abort.signal.aborted) return;
      try {
        const make = (skipCodecs: string[]) => makeReel(job.rec, clips, {
          names: job.names, me: job.me, light: job.light, signal: abort.signal, skipCodecs,
          onProgress: (p) => { this.progress = p; this.drawProgress(); },
        });
        // A codec whose encoder takes frames and never gives any back (the iOS simulator's H.264) is skipped
        // and the reel starts over with the next one, instead of "Cutting your highlights…" forever.
        const skip: string[] = [];
        let reel: Reel | null = null;
        while (!reel) {
          try { reel = await make(skip); } catch (e) {
            if (!(e instanceof EncoderStalled) || skip.includes(e.codec) || abort.signal.aborted) throw e;
            console.warn('highlight reel: encoder stalled, trying the next codec', e.codec);
            skip.push(e.codec);
            this.progress = 0; this.drawProgress();
          }
        }
        if (abort.signal.aborted) return;
        this.reel = reel;
        this.reelUrl = URL.createObjectURL(reel.blob);
        this.status = 'ready';
      } catch (e) {
        if (abort.signal.aborted) return;
        console.warn('highlight reel', e);
        this.status = 'error';
      }
      this.draw();
    })();
  }

  /** The results card went away (rematch, leave): stop and let go of the video. */
  reset() {
    this.abort?.abort();
    this.abort = null;
    if (this.reelUrl) URL.revokeObjectURL(this.reelUrl);
    this.reelUrl = '';
    this.reel = null;
    this.card = null;
    this.job = null;
    this.hint = '';
    this.progress = 0;
    this.root.innerHTML = '';
  }

  /** The card was re-rendered around the panel: a moved video pauses, so start it again. */
  attached() {
    const v = this.root.querySelector('video');
    if (v && v.paused) void v.play().catch(() => {});
  }

  private file(): File | null {
    if (!this.reel) return null;
    return new File([this.reel.blob], `snipefight-highlights-${stamp()}.${this.reel.ext}`, { type: this.reel.type });
  }

  private shareText() {
    const m = this.job?.summary;
    const foe = m?.versus.length === 1 ? m.versus[0].name : '';
    const head = !m ? 'Snipefight highlights' : m.result === 'win' ? `Won a Snipefight${foe ? ` vs ${foe}` : ''}` : m.result === 'draw' ? `Drew a Snipefight${foe ? ` with ${foe}` : ''}` : `Snipefight${foe ? ` vs ${foe}` : ''}`;
    return `${head}. Think you can snipe me? ${siteUrl()}`;
  }

  private async act(id: string) {
    const job = this.job;
    if (!job) return;
    if (id === 'save' && this.reel) {
      download(this.reel.blob, this.file()!.name);
      this.hint = 'Saved. Drop the video into a Discord chat to share it.';
    } else if (id === 'share') {
      const f = this.file();
      if (!f) return;
      const r = await shareFile(f, this.shareText());
      if (this.job !== job) return;
      if (r === 'failed') { download(this.reel!.blob, f.name); this.hint = 'Saved instead. Drop the video into a Discord chat to share it.'; }
    } else if (id === 'card' || id === 'copycard' || id === 'savecard') {
      let card: Blob;
      try {
        card = this.card ?? await matchCard(job.who, job.summary, job.career, this.reel?.poster ?? null);
      } catch { if (this.job === job) { this.hint = 'Could not draw the card.'; this.draw(); } return; }
      // Left or started another match while it drew: it belongs to that old match, not to whatever is showing now.
      if (this.job !== job) return;
      this.card = card;
      const f = new File([this.card], `snipefight-${stamp()}.png`, { type: 'image/png' });
      if (id === 'card' && canShareFile(f)) {
        const r = await shareFile(f, this.shareText());
        if (r !== 'failed') return;
      }
      const copied = id !== 'savecard' && await copyImage(this.card);
      if (this.job !== job) return;
      if (copied) this.hint = 'Card copied. Paste it into Discord with Ctrl+V (⌘V on a Mac).';
      else { download(this.card, f.name); this.hint = 'Card saved. Drop it into a Discord chat to share it.'; }
    } else if (id === 'retry') {
      this.start(job);
      return;
    }
    this.draw();
  }

  private drawProgress() {
    const bar = this.root.querySelector<HTMLElement>('.pm-bar i');
    if (bar) bar.style.width = `${Math.round(this.progress * 100)}%`;
  }

  private draw() {
    const job = this.job;
    if (!job) { this.root.innerHTML = ''; return; }
    const f = this.file();
    const touchShare = !!f && canShareFile(f);
    let reel = '';
    if (this.status === 'making') reel = `<div class="pm-making"><span>Cutting your highlights…</span><div class="pm-bar"><i style="width:${Math.round(this.progress * 100)}%"></i></div></div>`;
    else if (this.status === 'ready') reel = `<video src="${this.reelUrl}" autoplay muted loop playsinline controls preload="auto"></video>`;
    else if (this.status === 'none') reel = '<div class="pm-making"><span>No kills, no highlights this time.</span></div>';
    else if (this.status === 'unsupported') reel = '<div class="pm-making"><span>This browser can\'t make highlight videos. Try Chrome, Edge or Safari.</span></div>';
    else reel = '<div class="pm-making"><span>Couldn\'t make the highlights.</span><button data-pm="retry" class="linkish">Try again</button></div>';
    const clipBtns = this.status === 'ready'
      ? `${touchShare ? '<button data-pm="share" class="primary">Share clip</button>' : ''}<button data-pm="save"${touchShare ? '' : ' class="primary"'}>Download clip</button>`
      : '';
    // Discord on a computer: a copied image pastes straight in. Phones get the share sheet.
    const cardBtns = job.light ? '<button data-pm="card">Share card</button>' : '<button data-pm="copycard">Copy card</button><button data-pm="savecard" class="linkish">Save card</button>';
    const m = job.summary;
    const c = job.career;
    const foe = c && m.versus.length === 1 ? rivalOf(c, m.versus[0].name) : null;
    const career = c ? `<p class="pm-career">Career ${recordText(c)} · ${c.kills} kills${foe ? ` · vs ${escapeHtml(foe.name)} ${recordText(foe)}` : ''}</p>` : '';
    // Character unlocks (dev): anyone this match opened up, then how far to the next one.
    const before = c ? c.kills - m.kills : 0;
    const fresh = c ? unlockedBetween(before, c.kills) : [];
    const ci = Math.max(0, PALETTE.findIndex((p) => p.hex === job.who.color));
    const next = c ? nextUnlock(c.kills) : null;
    const unlocks = fresh.map((id) => `<div class="pm-unlock"><img src="skins/${id}-${ci}.webp" alt="" /><div><b>New character unlocked</b><span>${escapeHtml(skinName(id))}</span><small>Pick it in Your look on the menu</small></div></div>`).join('')
      + (next ? `<p class="pm-next">Next: ${escapeHtml(skinName(next.skin))} at ${next.kills} kills (${next.kills - (c?.kills ?? 0)} to go)</p>` : '');
    this.root.innerHTML = `<div class="pm-reel">${reel}</div>
      <div class="pm-side"><p class="eyebrow">Highlights</p>
        <div class="pm-btns">${clipBtns}${cardBtns}</div>
        ${this.hint ? `<p class="pm-hint">${escapeHtml(this.hint)}</p>` : ''}
        ${unlocks}${career}</div>`;
  }
}

/** The Stats page from the front screen: your career and head-to-head records, kept in this browser. */
export class CareerScreen {
  readonly root = document.createElement('div');
  private who: () => CardWho = () => ({ name: '', color: 0, photo: null });
  private hint = '';

  constructor(parent: HTMLElement) {
    this.root.className = 'career-screen';
    this.root.hidden = true;
    parent.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) { this.hide(); return; }
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cs]');
      if (b) void this.act(b.dataset.cs!);
    });
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && !this.root.hidden) { e.stopPropagation(); this.hide(); } }, true);
  }

  get open() { return !this.root.hidden; }

  show(who: () => CardWho) {
    this.who = who;
    this.hint = '';
    this.root.hidden = false;
    this.draw();
  }

  hide() { this.root.hidden = true; }

  private async act(id: string) {
    if (id === 'close') { this.hide(); return; }
    const c = loadCareer();
    const top = topRival(c);
    const png = await careerCard(this.who(), c, top);
    const f = new File([png], `snipefight-career-${stamp()}.png`, { type: 'image/png' });
    if (id === 'share' && canShareFile(f)) {
      const r = await shareFile(f, `My Snipefight record: ${recordText(c)}. Think you can snipe me? ${siteUrl()}`);
      if (r !== 'failed') return;
    }
    if (id !== 'save' && await copyImage(png)) this.hint = 'Card copied. Paste it into Discord with Ctrl+V (⌘V on a Mac).';
    else { download(png, f.name); this.hint = 'Card saved.'; }
    this.draw();
  }

  private draw() {
    const c = loadCareer();
    const stat = (label: string, value: string) => `<div class="cs-stat"><b>${value}</b><span>${label}</span></div>`;
    const rivals = Object.values(c.rivals).sort((a, b) => b.last - a.last).slice(0, 8);
    const touch = matchMedia('(pointer: coarse)').matches;
    const body = c.matches ? `
      <p class="cs-record">${recordText(c)}<small>wins – losses${c.draws ? ' – draws' : ''}</small></p>
      <div class="cs-grid">
        ${stat('Matches', String(c.matches))}${stat('Win rate', `${Math.round((100 * c.wins) / c.matches)}%`)}
        ${stat('Kills', String(c.kills))}${stat('K/D', kd(c))}
        ${stat('Accuracy', `${accuracy(c)}%`)}${stat('Longest hit', c.longest ? `${c.longest.toFixed(1)} m` : '–')}
        ${stat('Best streak', String(c.bestStreak))}${stat('Most kills in a match', String(c.bestKills))}
        ${stat('Blitz games won', String(c.gamesWon))}${stat('Railgun hits', String(c.railHits))}
      </div>
      ${rivals.length ? `<p class="eyebrow">Head to head</p><table class="cs-rivals"><tr><th></th><th>W–L</th><th>Kills</th><th>Deaths</th></tr>
        ${rivals.map((r) => `<tr><td>${escapeHtml(r.name)}</td><td>${recordText(r)}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`).join('')}</table>` : ''}
      <div class="cs-actions">${touch ? '<button data-cs="share" class="primary">Share card</button>' : '<button data-cs="copy" class="primary">Copy card</button><button data-cs="save">Save card</button>'}</div>
      ${this.hint ? `<p class="pm-hint">${escapeHtml(this.hint)}</p>` : ''}`
      : '<p class="cs-empty">Finish an online match and your record starts here.</p>';
    this.root.innerHTML = `<div class="cs-card"><div class="cs-head"><p class="eyebrow">Your stats</p><button data-cs="close" class="x" aria-label="Close">✕</button></div>
      ${body}<p class="cs-note">Kept in this browser only. Head to head goes by name.</p></div>`;
  }
}

/** The rival you've played most. */
function topRival(c: Career) {
  return Object.values(c.rivals).sort((a, b) => b.wins + b.losses + b.draws - (a.wins + a.losses + a.draws))[0] ?? null;
}
