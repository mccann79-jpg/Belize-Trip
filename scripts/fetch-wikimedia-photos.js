#!/usr/bin/env node
// One-off: fetch freely-licensed representative photos from Wikimedia for the
// cities that still use SVG placeholders. Each subject is mapped to a curated
// Wikipedia article title; we pull that article's lead image and download a
// ~1600px-wide rendition (capped to the original width) into photos/.
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'photos');
const UA = 'SabbaticalPlanner/1.0 (mccann79@gmail.com)';
const TARGET_W = 1600;

// city slug => [subject, Wikipedia title, opts?][]   opts: { lang }
const CITIES = {
  bruges: [
    ['Markt & Belfry', 'Belfry of Bruges'],
    ['Canals (Rozenhoedkaai)', 'Bruges'],
    ['Church of Our Lady', 'Church of Our Lady, Bruges'],
    ["Michelangelo's Madonna", 'Madonna of Bruges'],
    ['Groeningemuseum', 'Groeningemuseum'],
    ['Begijnhof', 'Béguinage de Bruges', { lang: 'fr' }],
  ],
  antwerp: [
    ['Antwerpen-Centraal', 'Antwerpen-Centraal railway station'],
    ['Cathedral of Our Lady', 'Cathedral of Our Lady (Antwerp)'],
    ['Grote Markt & Stadhuis', 'Grote Markt, Antwerp'],
    ['Descent from the Cross (Rubens)', 'The Elevation of the Cross (Rubens)'],
    ['Het Steen', 'Het Steen'],
  ],
  ghent: [
    ['Ghent Altarpiece', 'Ghent Altarpiece'],
    ["Saint Bavo's Cathedral", "Saint Bavo's Cathedral"],
    ['Gravensteen', 'Gravensteen'],
    ['Graslei & Korenlei', 'Graslei'],
    ['Old town', 'Ghent'],
  ],
  munich: [
    ['Munich Residenz', 'Munich Residenz'],
    ['Marienplatz & Neues Rathaus', 'Marienplatz'],
    ['Frauenkirche', 'Frauenkirche, Munich'],
    ['Viktualienmarkt', 'Viktualienmarkt'],
    ['Alte Pinakothek', 'Alte Pinakothek'],
    ['Englischer Garten', 'Englischer Garten'],
  ],
  wurzburg: [
    ['Würzburg Residence', 'Würzburger Residenz', { lang: 'de' }],
    ['Marienberg Fortress', 'Marienberg Fortress'],
    ['Alte Mainbrücke', 'Alte Mainbrücke', { lang: 'de' }],
    ['Würzburg Cathedral', 'Würzburg Cathedral'],
    ['Juliusspital (Franconian wine)', 'Juliusspital', { lang: 'de' }],
  ],
  nuremberg: [
    ['Kaiserburg', 'Nuremberg Castle'],
    ['Old town', 'Nuremberg'],
    ['Frauenkirche & Hauptmarkt', 'Frauenkirche, Nuremberg'],
    ['Documentation Center / Rally Grounds', 'Documentation Center Nazi Party Rally Grounds'],
    ['Schöner Brunnen', 'Schöner Brunnen'],
  ],
  padua: [
    ['Scrovegni Chapel', 'Scrovegni Chapel'],
    ['Palazzo della Ragione', 'Palazzo della Ragione, Padua'],
    ['Prato della Valle', 'Prato della Valle'],
    ['Basilica of Saint Anthony', 'Basilica of Saint Anthony of Padua'],
    ['Caffè Pedrocchi', 'Caffè Pedrocchi'],
  ],
  berchtesgaden: [
    ["Eagle's Nest (Kehlsteinhaus)", 'Kehlsteinhaus'],
    ['Königssee & St. Bartholomä', 'Königssee'],
    ['Schlossplatz / old town', 'Königliches Schloss Berchtesgaden', { lang: 'de' }],
    ['Obersalzberg', 'Obersalzberg'],
    ['Watzmann', 'Watzmann'],
  ],
  heidelberg: [
    ['Schloss Heidelberg', 'Heidelberg Castle'],
    ['Alte Brücke', 'Old Bridge (Heidelberg)'],
    ['Marktplatz & Altstadt', 'Heidelberg'],
  ],
  prague: [
    ['Charles Bridge', 'Charles Bridge'],
    ['Old Town Square', 'Old Town Square'],
    ['Prague Castle', 'Prague Castle'],
    ['Astronomical Clock', 'Prague astronomical clock'],
    ['Josefov', 'Josefov'],
    ['Vltava views', 'Vltava'],
    ['Petřín Hill', 'Petřín'],
    ['Pilsner at the source', 'Pilsner Urquell'],
  ],
  dresden: [
    ['The Zwinger', 'Zwinger (Dresden)'],
    ['Frauenkirche', 'Dresden Frauenkirche'],
    ['Brühlsche Terrasse', "Brühl's Terrace"],
  ],
  berlin: [
    ['Brandenburg Gate', 'Brandenburg Gate'],
    ['Holocaust Memorial', 'Memorial to the Murdered Jews of Europe'],
    ['Museum Island', 'Museum Island'],
    ['East Side Gallery', 'East Side Gallery'],
    ['Reichstag dome', 'Reichstag building'],
    ['Checkpoint Charlie', 'Checkpoint Charlie'],
    ['Prenzlauer Berg', 'Prenzlauer Berg'],
    ['TV Tower', 'Fernsehturm Berlin'],
  ],
  london: [
    ['Windsor Castle', 'Windsor Castle'],
    ['Tower of London', 'Tower of London'],
    ["St Paul's", "St Paul's Cathedral"],
    ['Wembley', 'Wembley Stadium'],
    ['Westminster', 'Palace of Westminster'],
    ['Tower Bridge', 'Tower Bridge'],
    ['Royal Cinque Ports golf', 'Royal Cinque Ports Golf Club'],
    ['West End', 'West End theatre'],
    ['Borough Market', 'Borough Market'],
    ['Hyde Park', 'Hyde Park, London'],
  ],
  paris: [
    ['Eiffel Tower', 'Eiffel Tower'],
    ['Sacré-Cœur', 'Sacré-Cœur, Paris'],
    ["Musée d'Orsay", "Musée d'Orsay"],
    ['Sainte-Chapelle', 'Sainte-Chapelle'],
    ['Rodin Museum', 'Musée Rodin'],
    ["Napoleon's Tomb", 'Les Invalides'],
    ['Le Marais', 'Le Marais'],
    ['Louvre', 'Louvre'],
    ['Seine bridges', 'Pont Alexandre III'],
    ['Notre-Dame', 'Notre-Dame de Paris'],
    ['Montmartre', 'Montmartre'],
    ['Café terrace', 'Les Deux Magots'],
  ],
  lyon: [
    ['Vieux-Lyon & Traboules', 'Vieux Lyon'],
    ['Fourvière Basilica', 'Basilica of Notre-Dame de Fourvière'],
    ['Roman amphitheater', 'Ancient Theatre of Fourvière'],
    ['Les Halles Paul Bocuse', 'Les Halles de Lyon Paul Bocuse', { lang: 'fr' }],
    ['Place Bellecour', 'Place Bellecour'],
  ],
  venice: [
    ["St. Mark's Basilica", "St Mark's Basilica"],
    ["Doge's Palace", "Doge's Palace"],
    ['Grand Canal', 'Grand Canal (Venice)'],
    ['Burano', 'Burano'],
    ['Vaporetto', 'Vaporetto'],
    ['Cannaregio', 'Cannaregio'],
  ],
  florence: [
    ['Uffizi Gallery', 'Uffizi'],
    ['Duomo dome', 'Florence Cathedral'],
    ['Ponte Vecchio', 'Ponte Vecchio'],
    ['Accademia (David)', 'David (Michelangelo)'],
    ['Oltrarno', 'Oltrarno'],
    ['Piazzale Michelangelo', 'Piazzale Michelangelo'],
    ['Siena day trip', 'Siena'],
    ['Tuscan table', 'Bistecca alla fiorentina'],
    ['Boboli Gardens', 'Boboli Gardens'],
  ],
  rome: [
    ['Colosseum + Forum', 'Colosseum'],
    ['Vatican Museums', 'Vatican Museums'],
    ['Sistine Chapel', 'Sistine Chapel'],
    ['Borghese Gallery', 'Galleria Borghese'],
    ['Pantheon', 'Pantheon, Rome'],
    ['Trastevere', 'Trastevere'],
    ['Trevi Fountain', 'Trevi Fountain'],
    ["St. Peter's", "St. Peter's Basilica"],
    ['Roman Forum', 'Roman Forum'],
    ['Spanish Steps', 'Spanish Steps'],
    ['Piazza Navona', 'Piazza Navona'],
    ['Roman trattoria', 'Carbonara'],
  ],
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

// fetch with retry/backoff honoring Retry-After on 429/503.
async function fetchRetry(url, opts = {}, tries = 6) {
  let wait = 1500;
  for (let i = 0; i < tries; i++) {
    const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    if (r.status === 429 || r.status === 503) {
      const ra = parseInt(r.headers.get('retry-after') || '', 10);
      const delay = Number.isFinite(ra) ? ra * 1000 : wait;
      await sleep(delay);
      wait = Math.min(wait * 2, 20000);
      continue;
    }
    return r;
  }
  return fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
}

// Resolve the lead image for an article. Returns {orig, origW, thumb} or null.
async function leadImage(title, lang) {
  // 1) REST summary
  const sUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/` + encodeURIComponent(title.replace(/ /g, '_'));
  const sr = await fetchRetry(sUrl, { headers: { Accept: 'application/json' } });
  if (sr.ok) {
    const d = await sr.json();
    const orig = d.originalimage && d.originalimage.source;
    const origW = d.originalimage && d.originalimage.width;
    const thumb = d.thumbnail && d.thumbnail.source;
    if (orig || thumb) return { orig, origW, thumb };
  }
  // 2) MediaWiki pageimages (catches articles REST omits an image for)
  const pUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=original%7Cthumbnail&pithumbsize=1600&redirects=1&titles=` + encodeURIComponent(title);
  const pr = await fetchRetry(pUrl, { headers: { Accept: 'application/json' } });
  if (pr.ok) {
    const d = await pr.json();
    const pages = d.query && d.query.pages;
    const page = pages && Object.values(pages)[0];
    if (page) {
      const orig = page.original && page.original.source;
      const origW = page.original && page.original.width;
      const thumb = page.thumbnail && page.thumbnail.source;
      if (orig || thumb) return { orig, origW, thumb };
    }
  }
  return null;
}

function sizedUrl({ orig, origW, thumb }) {
  if (thumb) {
    const w = origW ? Math.min(TARGET_W, origW) : TARGET_W;
    return thumb.replace(/\/\d+px-/, `/${w}px-`);
  }
  return orig;
}

async function download(url, dest) {
  const r = await fetchRetry(url, {});
  if (!r.ok) throw new Error('download HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}

(async () => {
  const manifest = {};
  // Pass one or more city slugs to fetch just those (e.g. `node fetch-wikimedia-photos.js bruges
  // ghent`). No args = every city in CITIES, which re-downloads photos already in photos/.
  const only = process.argv.slice(2).filter(a => !a.startsWith('-'));
  const entries = Object.entries(CITIES).filter(([slug]) => !only.length || only.includes(slug));
  if (only.length && !entries.length) {
    console.error(`No such city: ${only.join(', ')}. Known: ${Object.keys(CITIES).join(', ')}`);
    process.exit(1);
  }
  for (const [slug, subjects] of entries) {
    const files = [];
    for (let i = 0; i < subjects.length; i++) {
      const [subject, title, opts = {}] = subjects[i];
      const lang = opts.lang || 'en';
      const name = `${slug}_photo${i + 1}.jpg`;
      try {
        const img = await leadImage(title, lang);
        if (!img) throw new Error('no image for "' + title + '"');
        let bytes, lastErr;
        for (const url of [sizedUrl(img), img.orig, img.thumb].filter(Boolean)) {
          try { bytes = await download(url, path.join(OUT, name)); lastErr = null; break; }
          catch (e) { lastErr = e; }
        }
        if (lastErr) throw lastErr;
        files.push(name);
        console.log(`OK  ${name}  <- ${lang}:${title}  (${(bytes / 1024).toFixed(0)} KB)`);
      } catch (e) {
        console.log(`ERR ${name}  <- ${lang}:${title}  :: ${e.message}`);
        files.push(null);
      }
      await sleep(700);
    }
    manifest[slug] = files;
  }
  console.log('\n=== RESULT JSON ===');
  console.log(JSON.stringify(manifest));
})();
