/* Local test server: node dev.mjs  ->  http://localhost:4178
   Also serves the private guides next door (../study-guides/shelf) under /dev-books/, so the pretend family has real books.
   Those files never leave this PC: the published site has no /dev-books/. */
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname, extname, join, normalize, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo = dirname(fileURLToPath(import.meta.url));
const here = process.argv[2] ? resolve(process.argv[2]) : repo; // node dev.mjs <folder> serves a built site as the public would see it
const books = join(repo, '..', 'study-guides', 'shelf');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml'};

http.createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const root = path.startsWith('/dev-books/') && here === repo ? books : here;
  const file = normalize(join(root, path.replace(/^\/dev-books/, '')));
  if (!file.startsWith(root + sep) || file.includes(sep + '.git')) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, {'content-type': (types[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'}).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(+process.env.PORT || 4178, '127.0.0.1', () => console.log('Shelf on http://localhost:' + (process.env.PORT || 4178)));
