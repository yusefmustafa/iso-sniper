// Renders the logo intro's actors (logoSvg('actors'): the Ronin flipbook, shells, streaks; the word and the effects over
// it are drawn live by the menu, logoIntro.ts) frame by frame at 60 fps with a transparent
// background and encodes the menu's pre-rendered intro, public/logo/intro.mp4 (H.264, plays everywhere). Video has no
// portable alpha channel, so the frame is packed: colour (premultiplied) on top, alpha as grey below; render/logoIntro.ts
// recombines them in a small WebGL canvas. Needs the vite dev server on :5199 and ffmpeg.
//   npx vite --port 5199 &   node tools/logo-video.cjs
// The frame region is INTRO_FRAME from render/logo.ts (logoIntro.ts places the canvas from it too).
const { execFileSync } = require('child_process');
const { chromium } = require('playwright'); const fs=require('fs');
(async()=>{const b=await chromium.launch();
const dir=process.env.DIR||require('os').tmpdir()+'/sf-logo-video'; fs.rmSync(dir,{recursive:true,force:true}); fs.mkdirSync(dir);
const css=fs.readFileSync('/home/user/iso-sniper/src/style.css','utf8'); const i=css.indexOf('/* Snipefight logo'); const logoCss=css.slice(i);
const p0=await b.newPage(); await p0.goto('http://localhost:5199/'); const {svg,vb,R}=await p0.evaluate(async()=>{const m=await import('/src/render/logo.ts'); return {svg:m.logoSvg('actors'),vb:m.LOGO_VIEWBOX,R:m.INTRO_FRAME};}); await p0.close();
const [,,VW,VH]=vb.split(' ').map(Number), W=1200; // logo width in CSS px (x2 device scale): sharp at full-screen size
const p=await b.newPage({viewport:{width:2400,height:700},deviceScaleFactor:2});
await p.setContent(`<base href="http://localhost:5199/"><style>${logoCss} .sf-logo.intro{--d:0s !important}</style><body style="margin:0;background:transparent"><div id=w style="position:absolute;left:600px;top:150px;width:${W}px">${svg}</div></body>`);
await p.evaluate(()=>{for(const a of document.getAnimations()){a.pause(); a.currentTime=0;}}); await p.waitForTimeout(1500);
const k=W/VW, clip={x:600+R[0]*k, y:150+R[1]*k, width:(R[2]-R[0])*k, height:(R[3]-R[1])*k};
const N=138; // 2.3 s: the intro (slowed 1.2x, no start delay) until the exit dash is gone; the menu takes over right then
for(let f=0;f<N;f++){ const t=f*1000/60;
  await p.evaluate(t=>{for(const a of document.getAnimations()){a.pause(); a.currentTime=t;}},t);
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await p.screenshot({path:`${dir}/${String(f).padStart(4,'0')}.png`, clip, omitBackground:true}); }
await b.close();
const out='public/logo/intro';
const pack='[0:v]format=rgba,split[a][b];[a]premultiply=inplace=1,format=rgb24[c];[b]alphaextract,format=rgb24[m];[c][m]vstack,scale=2880:-2:flags=lanczos,format=yuv420p';
execFileSync('ffmpeg',['-y','-loglevel','error','-framerate','60','-i',`${dir}/%04d.png`,'-filter_complex',pack,'-c:v','libx264','-profile:v','high','-level','5.1','-preset','slow','-crf','18','-movflags','+faststart','-an',out+'.mp4']);
console.log('wrote', out+'.mp4');})();
