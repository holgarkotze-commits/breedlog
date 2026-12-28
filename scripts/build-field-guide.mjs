// Run from the repository root with Node and the Playwright Chromium used by browser certification.
// Both downloads use the public tour's real UI captures and Help chapter text.
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const chapters = JSON.parse(readFileSync("client/src/content/field-guide.json", "utf8"));
const dir = "client/public/guide";
const output = process.argv[2] || dir + "/za";
mkdirSync(output, { recursive: true });
const url = path => pathToFileURL(resolve(path)).href;
const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const image = (c, manual = false) => {
  const folder = manual && c.light ? "scripts/guide-light" : dir;
  return `<img class="screen" src="${url(folder + "/" + c.id + ".png")}" alt="${escape(c.alt)}">`;
};
const figure = ({photo}) => photo ? `<figure>
    <img src="${url(dir + "/flock/" + photo.file)}" alt="${escape(photo.alt)}">
    <figcaption>${escape(photo.alt)} · <a href="${photo.source}">${escape(photo.credit)}</a></figcaption>
  </figure>` : "";
const split = Math.ceil(chapters.length / 2);
const brand = `<header><img src="${url("client/src/assets/breedlog-logo-mark.png")}" alt="">BREEDLOG</header>`;
const pageNumber = n => String(n).padStart(2, "0");
const footer = n => `<footer>Developed by STITCH WORX<span>breedlog.stitchworx.net</span><b>${pageNumber(n)}</b></footer>`;
const styles = `
  @font-face {font-family: DM; src:url("${url("client/public/brand/fonts/dmsans/dmsans.ttf")}");font-weight:100 1000}
  * { box-sizing:border-box; }
  body { margin:0; font: 18px/1.42 DM,sans-serif; color:#102036; -webkit-print-color-adjust:exact; }
  section { position:relative; padding:46px 50px; break-after:page; }
  section:last-child {break-after:auto}
  header,footer,.bar,.row {display:flex; align-items:center}
  header {font-size:24px; font-weight:900;letter-spacing:.02em;gap:9px}
  header img {width:40px; border-radius:8px}
  .bar, footer {justify-content:space-between}
  .bar {border-bottom:1px solid #dea532; padding-bottom:18px}
  footer {position:absolute;bottom:30px;left:50px;right:50px;font-size:14px; border-top:1px solid #a9b5c6; padding-top:12px}
  footer b {font-variant-numeric:tabular-nums}
  .kicker {font-weight:800; text-transform:uppercase; letter-spacing:.12em; font-size:15px;color:#81520b}
  h1,h2,p {margin:0}
  h1,h2 {letter-spacing:-.04em; line-height:1.07; text-wrap:balance}
  h1 {font-size:68px}
  h2 {font-size:41px;margin:30px 0 15px}
  .intro {font-size:21px;line-height:1.42;color:#344860; text-wrap:pretty}
  .row {gap:36px;margin-top:32px;align-items:flex-start}
  .screen {display:block;width:250px;height:auto;flex:none}
  ol {list-style:none;margin:0;padding:0;counter-reset:step}
  li {position:relative;padding-left:35px;margin-bottom:23px;counter-increment:step}
  li:before {content:counter(step,decimal-leading-zero); position:absolute;left:0;color:#946006;font-weight:800}
  .note {margin-top:28px;padding-top:17px;border-top:2px solid #d29414;font-size:17px;color:#314762}
  .row .task {flex:1; min-width:0}
  .row .screen {outline:1px solid #c2cad4}
  figure {margin:0}
  figure img {display:block;width:auto;max-width:100%;max-height:178px}
  figcaption {margin-top:6px;font-size:13px;color:#475a70}
  figcaption a {color:inherit;text-underline-offset:3px}
  .task:has(figure) li {margin-bottom:16px}
  .tour figure {margin-top:22px}
  .tour figure img {max-height:242px}
  .tour .chapter > * {flex-shrink:0}
  .tour figcaption {color:#b4c4d6;font-size:15px}
  .tour .chapter:has(figure) {top:88px;bottom:78px}
  .tour .chapter:has(figure) h2 {margin:12px 0 14px}
  .tour .chapter:has(figure) p {font-size:25px}
  .cover, .tour {background:#040e1d;color:white}
  .cover header,.tour header,.cover .kicker,.tour .kicker,.cover b,.tour b {color:#ffc553}
  .cover footer,.tour footer {color:#c4cfdf;border-color:#586477}
  .cover .row {align-items:center; margin-top:88px;gap:24px}
  .cover .screen {width:300px;outline:none}
  .cover h1 {margin:20px 0 28px}
  .cover p {color:#d1dcee;font-size:23px}
  .contents nav {display:grid;grid-template-columns:1fr 1fr;gap:0 32px}
  .contents a {display:flex;gap:10px;color:inherit;text-decoration:none;font-size:16px;line-height:1.3;padding:5px 0;border-bottom:1px solid #ccd4dd}
  .contents a b {color:#81520b;margin-left:auto}
  .contents h3 {margin:13px 0 0;font-size:17px}
  .tour {padding:40px 70px}
  .tour header {font-size:28px}
  .tour .screen {position:absolute;right:114px;top:30px;width:283px}
  .tour .chapter {width:680px;position:absolute;top:80px;bottom:118px;display:flex;flex-direction:column;justify-content:center}
  .tour h2 {font-size:45px;margin:22px 0}
  .tour p {font-size:29px;color:#d6e2f3;line-height:1.4;text-wrap:pretty}
  .tour .kicker {font-size:18px}
  .tour footer {left:70px;right:70px;bottom:21px}
  .tour .contents-list {display:grid;grid-template-columns:1fr 1fr;gap:22px 52px;margin-top:36px}
  .contents-list a {font-size:27px;color:white;text-decoration:none;border-top:1px solid #46536a;padding-top:12px}
  .contents-list b {display:inline-block;width:65px}
`;

const browser = await chromium.launch();
try {
  for (const manual of [true,false]) {
    const page = await browser.newPage();
    const [w,h] = manual ? [794,1123] : [1280,720];
    const title = manual ? "User manual" : "About BREEDLOG";
    const header = group => `<div class="bar">${brand}<div class="kicker">${group}</div></div>`;
    const coverScreen = chapters.find(c => c.id === "profile");
    const cover = manual
      ? `<section class="cover">${header("Field guide")}<div class="row"><div><h1>${title}</h1><p>From the first ear tag to the next breeding season, keep each animal’s story in one place.</p></div>${image(coverScreen,true)}</div>${footer(1)}</section>`
      : `<section class="tour">${brand}<div class="chapter"><h1>${title}</h1><p style="margin-top:26px">Find a tag, record a lamb and follow its growth. Take a walk through a sample flock.</p></div>${image(coverScreen)}</section>`;
    const groups = [...new Set(chapters.map(c => c.section))];
    const contents = manual
      ? `<section class="contents">${header("User manual")}<h2>Find a task</h2><p class="intro">Select a title to go to the instructions. The tags and records are examples.</p><nav>${[0,split].map(start=>`<div>${chapters.slice(start,start+split).map((c,j)=>`
        ${j && c.section === chapters[start+j-1].section ? "" : `<h3>${c.section}</h3>`}
        <a href="#${c.id}">${escape(c.title)}<b>${pageNumber(start+j+3)}</b></a>`).join("")}</div>`).join("")}</nav>${footer(2)}</section>`
      : `<section class="tour">${brand}<h2>Inside the app</h2><div class="contents-list">${groups.map(g=>`<a href="#${chapters.find(c=>c.section===g).id}"><b>${pageNumber(chapters.findIndex(c=>c.section===g)+3)}</b>${g}</a>`).join("")}</div>${footer(2)}</section>`;
    const pages = chapters.map((c,i)=>manual
      ? `<section id="${c.id}">${header(c.section)}<h2>${escape(c.title)}</h2><p class="intro">${escape(c.intro)}</p><div class="row">${image(c,true)}<div class="task"><ol>${c.steps.map(s=>`<li>${escape(s)}</li>`).join("")}</ol>${figure(c)}</div></div><p class="note">${escape(c.note)}</p>${footer(i+3)}</section>`
      : `<section class="tour" id="${c.id}">${brand}<div class="chapter"><div class="kicker">${c.section}</div><h2>${escape(c.title)}</h2><p>${escape(c.intro)}</p>${figure(c)}</div>${image(c)}${footer(i+3)}</section>`).join("");
    await page.goto(url("client/public/manifest.json"));
    await page.setContent(`<!doctype html><html lang="en"><title>${manual ? "BREEDLOG User manual" : title}</title><style>${styles}
      @page {size:${w}px ${h}px;margin:0}section{width:${w}px;height:${h}px}
    </style><body>${cover}${contents}${pages}</body></html>`);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(i=>i.decode()));
      for (const s of document.querySelectorAll("section")) {
        const brand = s.querySelector(":scope > header");
        const chapter = s.querySelector(".chapter");
        if (brand && chapter && brand.getBoundingClientRect().bottom > chapter.firstElementChild.getBoundingClientRect().top)
          throw Error("Header overlap in "+s.id);
        const foot=s.querySelector("footer")?.getBoundingClientRect().top ?? s.getBoundingClientRect().bottom;
        for(const el of s.querySelectorAll(":scope > :not(footer)")) {
          if (el.getBoundingClientRect().bottom > foot || el.scrollWidth > el.clientWidth+1 || (el === chapter && el.lastElementChild.getBoundingClientRect().bottom > foot))
            throw Error("Overflow in "+s.id+" "+el.tagName+" by "+Math.ceil(el.getBoundingClientRect().bottom-foot));
        }
      }
    });
    const path=output+"/BREEDLOG-"+(manual?"manual":"tour")+".pdf";
    await page.pdf({path, printBackground:true, preferCSSPageSize:true, tagged:true, outline:true});
    console.log(path, chapters.length + 2, "pages");
    await page.close();
  }
} finally { await browser.close(); }
