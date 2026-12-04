#!/usr/bin/env node
// Generates labeled SVG placeholder images, one per slideshow slot, into photos/.
// Naming convention: {cityslug}_photo{n}.svg  — replace any of these with a real
// photo (any format) and update that filename in the stop's "photos" array.
// Re-runnable; it only writes files that don't already exist, so it never
// clobbers real photos you've dropped in.
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'photos');
fs.mkdirSync(OUT, { recursive: true });

// Country accent colors (mirrors styles.css country vars).
const CC = { nl:'#E8740C', be:'#BE8A00', de:'#2C2A28', at:'#C8102E', cz:'#2E6CB5', uk:'#13294B', fr:'#0044A0', it:'#149A4B' };

// Per-city suggested subjects. Count of subjects === number of placeholders.
const CITIES = [
  ['Amsterdam','nl',['Rijksmuseum','Van Gogh Museum','Jordaan canals','Canal houses','Bicycles & bridges','Brown café']],
  ['Ghent','be',['Gravensteen castle','Graslei & Korenlei','Sint-Baafskathedraal']],
  ['Bruges','be',['The Belfry','Markt Square','Canal boat tour','Bruges canals','Belgian beer']],
  ['Cologne','de',['Kölner Dom','Cathedral interior','Rhine riverfront']],
  ['Bacharach','de',['Rhine riverfront','Burg Stahleck','Town wall & towers','Vineyard slopes','Half-timbered streets']],
  ['Heidelberg','de',['Schloss Heidelberg','Alte Brücke','Marktplatz & Altstadt']],
  ['Munich','de',['Marienplatz','English Garden','Nymphenburg Palace','Hofbräuhaus','Alte Pinakothek','Beer garden']],
  ['Salzburg','at',['Hohensalzburg Fortress','Altstadt','Mirabell Gardens','Mozart’s Birthplace']],
  ['Vienna','at',['Kunsthistorisches Museum','Belvedere','Ringstrasse','Opera House','Schönbrunn','Coffeehouse','St. Stephen’s','Naschmarkt']],
  ['Prague','cz',['Charles Bridge','Old Town Square','Prague Castle','Astronomical Clock','Josefov','Vltava views','Petřín Hill','Pilsner at the source']],
  ['Dresden','de',['The Zwinger','Frauenkirche','Brühlsche Terrasse']],
  ['Berlin','de',['Brandenburg Gate','Holocaust Memorial','Museum Island','East Side Gallery','Reichstag dome','Checkpoint Charlie','Prenzlauer Berg','TV Tower']],
  ['London','uk',['Windsor Castle','Tower of London','St Paul’s','Wembley','Westminster','Tower Bridge','Royal Cinque Ports golf','West End','Borough Market','Hyde Park']],
  ['Paris','fr',['Eiffel Tower','Sacré-Cœur','Musée d’Orsay','Sainte-Chapelle','Rodin Museum','Napoleon’s Tomb','Le Marais','Louvre','Seine bridges','Notre-Dame','Montmartre','Café terrace']],
  ['Lyon','fr',['Vieux-Lyon & Traboules','Fourvière Basilica','Roman amphitheater','Les Halles Paul Bocuse','Place Bellecour']],
  ['Venice','it',['St. Mark’s Basilica','Doge’s Palace','Grand Canal','Burano','Vaporetto','Cannaregio']],
  ['Florence','it',['Uffizi Gallery','Duomo dome','Ponte Vecchio','Accademia (David)','Oltrarno','Piazzale Michelangelo','Siena day trip','Tuscan table','Boboli Gardens']],
  ['Rome','it',['Colosseum + Forum','Vatican Museums','Sistine Chapel','Borghese Gallery','Pantheon','Trastevere','Trevi Fountain','St. Peter’s','Roman Forum','Spanish Steps','Piazza Navona','Roman trattoria']],
];

const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '');
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
// Darken a #rrggbb hex by factor (0..1).
function darken(hex, f){
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n>>16)&255)*f), g = Math.round(((n>>8)&255)*f), b = Math.round((n&255)*f);
  return '#' + [r,g,b].map(x=>x.toString(16).padStart(2,'0')).join('');
}

function svg(city, cc, subject, n, total){
  const c1 = CC[cc] || '#444';
  const c2 = darken(c1, 0.45);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675" role="img" aria-label="${esc(city)} — ${esc(subject)} (placeholder)">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/>
      <stop offset="1" stop-color="${c2}"/>
    </linearGradient>
    <linearGradient id="v" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.45" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.55"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="675" fill="url(#g)"/>
  <g fill="#f5f0e8" opacity="0.12">
    <circle cx="980" cy="150" r="220"/>
    <circle cx="180" cy="560" r="150"/>
  </g>
  <rect width="1200" height="675" fill="url(#v)"/>
  <g transform="translate(64,150)" fill="#f5f0e8" opacity="0.9">
    <rect x="0" y="0" width="84" height="60" rx="8" fill="none" stroke="#f5f0e8" stroke-width="4"/>
    <rect x="26" y="-12" width="32" height="16" rx="4" fill="#f5f0e8"/>
    <circle cx="42" cy="30" r="18" fill="none" stroke="#f5f0e8" stroke-width="4"/>
  </g>
  <text x="64" y="540" font-family="Georgia, 'Times New Roman', serif" font-size="84" font-weight="700" fill="#f5f0e8">${esc(city)}</text>
  <text x="66" y="588" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="500" fill="#f5f0e8" opacity="0.92">${esc(subject)}</text>
  <text x="1136" y="84" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" letter-spacing="3" fill="#f5f0e8" opacity="0.85">PHOTO ${n} / ${total}</text>
  <text x="64" y="636" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="400" fill="#f5f0e8" opacity="0.7">placeholder — drop a real photo at photos/${slug(city)}_photo${n}.…</text>
</svg>
`;
}

let written = 0, skipped = 0;
const manifest = {};
for (const [city, cc, subjects] of CITIES){
  const s = slug(city);
  manifest[city] = [];
  subjects.forEach((subject, i) => {
    const n = i + 1;
    const file = `${s}_photo${n}.svg`;
    manifest[city].push(file);
    const fp = path.join(OUT, file);
    if (fs.existsSync(fp)) { skipped++; return; }
    fs.writeFileSync(fp, svg(city, cc, subject, n, subjects.length));
    written++;
  });
}
fs.writeFileSync(path.join(__dirname, 'photo-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Placeholders written: ${written}, skipped (existing): ${skipped}`);
console.log(`Cities: ${CITIES.length}, total slots: ${CITIES.reduce((a,[,,s])=>a+s.length,0)}`);
