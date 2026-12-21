// A tiny TCP proxy in front of PowerSync that tests can switch off. `context.setOffline()`
// does not reach PowerSync's worker connection in Chromium (see e2e/README.md), so this is the
// brief 10 fallback ("a small proxy the test switches off"), without needing Toxiproxy.
//
//   app -> :8090 (this proxy) -> :8080 (PowerSync)       control: POST :8091/cut, /restore
import { createServer, connect } from 'node:net';
import { createServer as createHttp } from 'node:http';

const [LISTEN, TARGET, CONTROL] = [8090, 8080, 8091];
const sockets = new Set();
let cut = false;

createServer((client) => {
  if (cut) return client.destroy();
  const upstream = connect(TARGET, '127.0.0.1');
  for (const s of [client, upstream]) {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
    s.on('error', () => s.destroy());
  }
  client.pipe(upstream).pipe(client);
}).listen(LISTEN, '127.0.0.1');

createHttp((req, res) => {
  if (req.url === '/cut') {
    cut = true;
    for (const s of sockets) s.destroy();
  } else if (req.url === '/restore') cut = false;
  else if (req.url !== '/health') return res.writeHead(404).end();
  res.writeHead(200).end(JSON.stringify({ cut }));
}).listen(CONTROL, '127.0.0.1');
