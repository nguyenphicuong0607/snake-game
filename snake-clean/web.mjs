import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, extname} from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));

const types = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
};

export function handler(req, res) {
  let path;

  try {
    path = decodeURIComponent(
      new URL(req.url, 'http://localhost').pathname
    );
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }

  if (path === '/') path = '/index.html';

  const allowed = [
    'index.html',
    'style.css',
    'app.mjs',
    'engine.mjs',
    'cycles.mjs',
    'planner.mjs',
    'game.mjs',
    'worker.mjs'
  ];

  if (!allowed.includes(path.slice(1))) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  readFile(resolve(root, '.' + path))
    .then(data => {
      res.writeHead(200, {
        'Content-Type': types[extname(path)],
        'Cache-Control': 'no-store'
      });

      res.end(req.method === 'HEAD' ? undefined : data);
    })
    .catch(() => {
      res.writeHead(500);
      res.end(
        'Missing release file. Extract the whole snake-clean folder.'
      );
    });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createServer(handler);

  server.on('error', error => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Cổng ${port} đang bận. Dừng server cũ bằng Ctrl+C hoặc chạy PORT=3001 node web.mjs.`
        : error.message
    );

    process.exitCode = 1;
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(
      `Snake Lab 2.0 — http://localhost:${port}\nCodespaces: mở tab PORTS → cổng ${port} → Open in Browser.`
    );
  });
}