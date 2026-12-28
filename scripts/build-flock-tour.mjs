// Run node scripts/build-flock-tour.mjs to rebuild the tour independently of the field manual.
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const slides = JSON.parse(readFileSync("client/src/content/flock-tour.json","utf8"));
const manual = JSON.parse(readFileSync("client/src/content/field-guide.json","utf8"));
const dir = "client/public/guide/tour";
const output = process.argv[2] || dir;
mkdirSync(output, {recursive:true});
const url = f => pathToFileURL(resolve(f)).href;
const text = s => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const fmt = i => String(i).padStart(2,"0");
const groups = [...new Set(slides.map(c => c.section))];
const photos = JSON.parse(readFileSync("scripts/tour-credits.json","utf8"));
const hash = f => createHash("sha256").update(readFileSync(f)).digest("hex");
const seen = new Set(manual.filter(c=>c.photo).map(c=>hash("client/public/guide/flock/"+c.photo.file)));
assert.deepEqual(slides.map(c=>c.id),manual.map(c=>c.id));
const credits = [photos.cover,photos.contents,...slides.flatMap(c=>c.photo?[c.photo]:[])];
assert.ok(credits.length >= 36);
for (const record of photos.screenSources) {
  assert(!seen.has(record.sha256), "Duplicate in-screen source " + record.original);
  seen.add(record.sha256);
}
const screens = new Set(manual.map(s => hash("client/public/guide/" + s.id + ".png")));
for (const slide of slides) {
  const digest = hash(dir+"/screens/"+slide.id+".png");
  assert(!screens.has(digest), "Duplicate app screen: " + slide.id);
  screens.add(digest);
}
for (const f of credits) {
  const digest = hash(dir+"/"+f.file);
  if (photos.originals[f.file].license) assert.equal(f.source, photos.originals[f.file].source);
  assert(!seen.has(digest),"Duplicate photo "+f.file);
  assert.equal(digest,photos.originals[f.file].sha256);
  seen.add(digest);
}
const brand = `<div class="brand"><img src="${url("client/src/assets/breedlog-logo-mark.png")}" alt="">BREEDLOG</div>`;
const number = n => `<span class="num">${fmt(n)} <span>/</span> ${slides.length+2}</span>`;
const header = (label,n) => `<header>${brand}<b>${text(label)}</b>${number(n)}</header>`;
function photo(f) {
  const origin = photos.originals[f.file];
  const label = origin.source.startsWith("https://") ? `<a href="${text(origin.source)}">${text(f.credit)}</a>` : text(f.credit);
  const license = origin.license ? ` · <a href="${text(origin.license)}">Licence</a> · unchanged` : "";
  return `<figure><img src="${url(dir+"/"+f.file)}" alt="${text(f.alt)}"><figcaption>${text(f.alt)} <span>· ${label}${license}</span></figcaption></figure>`;
}
const cover = `<section class="opening" id="opening">
  <div>${brand}<p class="label">South Africa &nbsp; / &nbsp; App tour</p>
  <h1>Know your<br><em>flock.</em></h1>
  <p>One tag brings up the animal, its history and the next job in the pen.</p>
  <a class="start" href="#index">Explore BREEDLOG &nbsp; →</a></div>
  ${photo(photos.cover)}</section>`;
const index = `<section id="index">${header("About BREEDLOG",2)}
  <div class="spread contents"><div><h2>Find your way</h2>
  <nav>${groups.map(g=>{
    const i=slides.findIndex(c=>c.section===g);
    return `<a href="#${slides[i].id}"><em>${fmt(i+3)}</em> ${text(g)} <span>→</span></a>`;
  }).join("")}</nav><small>The app screens show a sample sheep flock. Breed photographs illustrate fieldwork and are separate from the sample records.</small></div>${photo(photos.contents)}</div>
</section>`;
const pages=slides.map((s,i)=>{
  const screen=`<img class="screen" src="${url(dir+"/screens/"+s.id+".png")}" alt="${text(s.alt)}">`;
  const words=`<div class="words"><b>${text(s.section)}</b><h2>${text(s.title)}</h2>
    <p>${text(s.intro)}</p><aside>${text(s.tip)}</aside></div>`;
  const media=s.photo ? photo(s.photo) : "";
  return `<section id="${s.id}">${header("App tour",i+3)}
    <div class="spread ${s.photo?"illustrated":"focus"} ${i%3===1?"reverse":""}">
      ${words}${media}${screen}
    </div>
    <footer><a href="#index">↑ &nbsp; Contents</a><span>STITCH WORX &nbsp; / &nbsp; breedlog.stitchworx.net</span>
    <a href="#${slides[i+1]?.id || "opening"}">${i+1===slides.length?"Back to start":"Next"} &nbsp; →</a></footer>
  </section>`;
}).join("");
const css=`
@font-face {font-family:DM;src:url("${url("client/public/brand/fonts/dmsans/dmsans.ttf")}");font-weight:100 1000}
@page {size:1440px 810px;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font:24px/1.36 DM,sans-serif;color:#f8f9fc;-webkit-print-color-adjust:exact}
section{width:1440px;height:810px;padding:0 54px;break-after:page;background:radial-gradient(ellipse at 80% 40%,#132842,#050e1c 70%);overflow:hidden}
section:last-child{break-after:auto}
a{color:inherit;text-decoration:none}
header,footer,.brand,nav a{display:flex;align-items:center;justify-content:space-between}
header{height:81px;border-bottom:1px solid #445065;gap:35px}
.brand{font-size:26px;font-weight:900;color:#ffca54;gap:9px;justify-content:flex-start}
.brand img{width:42px}
header b{margin-left:auto;color:#c6d4e7}
b,.label,.num{font-size:17px;text-transform:uppercase;letter-spacing:.14em;font-weight:750}
.num{font-variant-numeric:tabular-nums;color:#ffd074}
.num span{color:#708199}
footer{height:62px;border-top:1px solid #43516a;font-size:17px;color:#bbcadf}
footer a,.words b,.label,em,nav a span{color:#ffcb59;font-style:normal;font-weight:750}
.spread{display:grid;height:667px;align-items:center;gap:42px}
.illustrated{grid-template-columns:433px minmax(0,1fr) 282px}
.reverse.illustrated{grid-template-columns:minmax(0,1fr) 433px 282px}
.reverse.illustrated figure{grid-row:1;grid-column:1}
.focus{grid-template-columns:690px 320px;justify-content:space-evenly}
.focus.reverse .screen{grid-column:1;grid-row:1}
.focus.reverse{grid-template-columns:320px 690px}
.screen{max-width:100%;max-height:613px;justify-self:center;outline:1px solid #41516c;border-radius:16px}
h1,h2{line-height:1.02;letter-spacing:-.05em;text-wrap:balance}
h2{font-size:53px;font-weight:770;margin:19px 0 26px}
.focus h2{font-size:72px}
p{font-size:26px;color:#d9e3f2;text-wrap:pretty}
.focus p{font-size:30px}
aside{font-size:22px;text-wrap:pretty;margin-top:35px;border-left:3px solid #edb340;padding-left:17px;color:#c4d2e5}
figure{width:100%;max-height:630px}
figure img{width:auto;height:auto;display:block;max-width:100%;max-height:552px;margin:auto}
figcaption{margin-top:12px;text-align:center;color:#ffcd66;font-size:16px;font-weight:650}
figcaption span,small{color:#b9c8df;font-weight:450}
figcaption a{text-decoration:underline;text-underline-offset:3px}
.opening{display:grid;grid-template-columns:520px minmax(0,1fr);align-items:center;gap:35px}
.opening .brand{font-size:32px}
.opening .brand img{width:55px}
.opening .label{margin:90px 0 18px}
.opening h1{font-size:94px;margin-bottom:26px;line-height:.96}
.opening .start{display:inline-block;font-size:22px;font-weight:750;color:#091424;background:#ffc752;padding:14px 23px;border-radius:12px;margin-top:46px}
.opening figure{max-height:730px}
.opening figure img{max-height:680px;max-width:100%}
.contents{grid-template-columns:550px minmax(0,1fr);height:705px;gap:95px}
.contents h2{font-size:65px;margin:0 0 35px}
nav a{border-bottom:1px solid #4a5569;padding:11px 0;gap:22px;font-size:26px}
nav a span{margin-left:auto}
small{display:block;font-size:19px;margin-top:27px}
`;
const browser=await chromium.launch();
try{
  const p=await browser.newPage({viewport:{width:1440,height:810}});
  await p.goto(url("client/public/manifest.json"));
  await p.setContent(`<!doctype html><html lang="en"><title>BREEDLOG | South Africa app tour</title><style>${css}</style><body>${cover}${index}${pages}</body></html>`);
  await p.evaluate(async()=>{
    await document.fonts.ready;
    for (const i of document.images) {
      try { await i.decode(); } catch { throw Error("Cannot decode " + i.src); }
    }
    for(const page of document.querySelectorAll("section")){
      for(const el of [page,...page.querySelectorAll(".spread,.words,figure,.screen,.spread > div")]){
        const bounds=el.getBoundingClientRect();
        const limit=el.parentElement.getBoundingClientRect();
        if(el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1 || bounds.top<limit.top-1 || bounds.bottom>limit.bottom+1)
          throw Error("Overflow on "+page.id+" "+el.tagName+" "+el.className);
      }
    }
  });
  const path=output+"/BREEDLOG-tour.pdf";
  await p.pdf({path,printBackground:true,preferCSSPageSize:true,tagged:true,outline:true});
  console.log(path,slides.length+2,"pages",credits.length,"distinct original photographs");
}finally{await browser.close()}
