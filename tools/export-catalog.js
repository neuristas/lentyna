/*
 * Lentyna – katalogo eksportas (atsarginis būdas, kai „Microsoft Graph“ prieiga negalima).
 *
 * 1. Kompiuterio naršyklėje atverkite bendrinamą „OneDrive“ aplanką (turite būti prisijungę).
 * 2. Atverkite kūrėjo įrankius (F12) → „Console“, įklijuokite visą šį tekstą ir spauskite „Enter“.
 * 3. Atsisiųstą failą „lentyna-katalogas.json“ importuokite: Lentyna → Nustatymai → Katalogo importas.
 *
 * Scenarijus tik SKAITO failų sąrašą per „SharePoint“ REST API su jūsų naršyklės sesija.
 * Jis nieko nekeičia, nesiunčia duomenų trečiosioms šalims, o nuorodos į failus yra tos,
 * kurias grąžina pati „SharePoint“.
 */
(async () => {
  const q = new URLSearchParams(location.search);
  const root = q.get('id') || prompt('Aplanko kelias, pvz. /personal/vardas/Documents/epub');
  if (!root) return;
  const web = (root.match(/^\/(?:personal|sites|teams)\/[^/]+/) || [''])[0];
  const api = `${location.origin}${web}/_api/web`;
  const opt = { headers: { accept: 'application/json;odata=nometadata' }, credentials: 'include' };
  const lit = (s) => encodeURIComponent(s.replace(/'/g, "''"));
  const books = [];
  // „SharePoint“ vienam užklausos atsakymui taiko ribą ir ne visada grąžina „nextLink“,
  // todėl puslapiuojama aiškiai su $skip, kol gaunamas nepilnas puslapis.
  const PAGE = 1000;
  const all = async (url) => {
    const out = [];
    for (let skip = 0; ; skip += PAGE) {
      const r = await fetch(`${url}&$orderby=Name&$top=${PAGE}&$skip=${skip}`, opt);
      if (!r.ok) throw new Error(`SharePoint atsakė ${r.status} (${url})`);
      const page = (await r.json()).value || [];
      out.push(...page);
      if (page.length < PAGE) return out;
    }
  };
  const walk = async (path) => {
    const base = `${api}/GetFolderByServerRelativePath(decodedurl='${lit(path)}')`;
    const files = await all(`${base}/Files?$select=Name,ServerRelativeUrl,Length,TimeCreated,TimeLastModified,UniqueId`);
    for (const f of files) {
      if (!/\.epub$/i.test(f.Name)) continue;
      books.push({
        id: f.UniqueId,
        name: f.Name,
        path: path.slice(root.length).replace(/^\//, ''),
        url: location.origin + f.ServerRelativeUrl.split('/').map(encodeURIComponent).join('/'),
        size: Number(f.Length) || 0,
        created: f.TimeCreated,
        modified: f.TimeLastModified,
      });
    }
    console.log(`Lentyna: ${path} – iš viso rasta ${books.length}`);
    const folders = await all(`${base}/Folders?$select=Name,ServerRelativeUrl`);
    for (const d of folders) if (d.Name !== 'Forms') await walk(d.ServerRelativeUrl);
  };
  await walk(root);
  const blob = new Blob([JSON.stringify({ source: 'lentyna-catalog', version: 1, host: location.host, root, exportedAt: new Date().toISOString(), books }, null, 1)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'lentyna-katalogas.json' });
  document.body.append(a);
  a.click();
  a.remove();
  console.log(`Lentyna: eksportuota knygų – ${books.length}`);
})();
