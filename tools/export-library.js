/*
 * Lentyna – privataus bibliotekos serverio sąrašo eksportas.
 * Reikia tik tada, kai serveris neleidžia Lentynai jungtis tiesiogiai (nėra CORS antraštės).
 *
 * 1. Naršyklėje atverkite bibliotekos serverio pradžios puslapį.
 * 2. F12 → „Console“: įklijuokite šį tekstą ir spauskite „Enter“.
 * 3. „lentyna-serveris.json“ importuokite: Lentyna → Nustatymai → Importuoti katalogą.
 */
(async () => {
  const j = await (await fetch('/api/books')).json();
  const keep = ['id', 'path', 'format', 'title', 'author', 'language', 'size', 'added_at', 'genre', 'genre2', 'cover'];
  const books = (Array.isArray(j) ? j : j.books).map((b) => Object.fromEntries(keep.map((k) => [k, b[k]])));
  const file = new Blob([JSON.stringify({ source: 'lentyna-library', version: 1, origin: location.origin, books })], { type: 'application/json' });
  if (window.__lentynaHold) return void (window.__lentynaFile = file);
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: 'lentyna-serveris.json' });
  document.body.append(a);
  a.click();
  a.remove();
  console.log(`Lentyna: eksportuota knygų – ${books.length}`);
})();
