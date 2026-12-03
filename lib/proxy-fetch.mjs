// One HTTPS request through an HTTP CONNECT proxy.
//
// Node's fetch has no proxy option, and this provider host is unreachable on the
// direct path: the TLS handshake is reset before any HTTP status appears, so the
// request never reaches the server and no amount of retrying helps. A tunnel
// built here fixes both halves — the proxy resolves the hostname (a polluted
// local resolver cannot hand back a wrong address) and it carries the bytes past
// whatever filters the direct connection.

import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

const DEFAULT_TIMEOUT = 30000;

/** Is this string usable as a proxy address? Empty means "no proxy". */
export function isProxyUrl(value) {
  try {
    const u = new URL(String(value ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Open a CONNECT tunnel and hand back the raw socket. */
function connectTunnel(proxyUrl, host, port, timeoutMs) {
  const proxy = new URL(proxyUrl);
  const auth = proxy.username
    ? 'Basic ' + Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64')
    : '';
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: proxy.hostname,
      port: Number(proxy.port) || 80,
      method: 'CONNECT',
      path: `${host}:${port}`,
      headers: { host: `${host}:${port}`, ...(auth ? { 'proxy-authorization': auth } : {}) },
      timeout: timeoutMs,
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`代理拒绝连接 ${host}:${port}（HTTP ${res.statusCode}）`));
        return;
      }
      resolve(socket);
    });
    req.once('timeout', () => req.destroy(new Error('代理连接超时')));
    req.once('error', reject);
    req.end();
  });
}

/**
 * fetch-shaped request sent through `proxyUrl`. The result carries what the
 * callers here read — ok, status, text, json — so it can stand in for fetch.
 */
export async function proxiedFetch(url, init = {}, proxyUrl) {
  if (!isProxyUrl(proxyUrl)) throw new Error('代理地址要以 http:// 或 https:// 开头');
  const u = new URL(url);
  const secure = u.protocol === 'https:';
  const host = u.hostname;
  const port = Number(u.port) || (secure ? 443 : 80);
  const timeoutMs = Number(init.timeoutMs) || DEFAULT_TIMEOUT;
  const socket = await connectTunnel(proxyUrl, host, port, timeoutMs);
  const body = init.body && typeof init.body !== 'string' ? JSON.stringify(init.body) : init.body;
  const headers = { ...(init.headers || {}), host: port === (secure ? 443 : 80) ? host : `${host}:${port}` };
  if (body) headers['content-length'] = Buffer.byteLength(body);

  return new Promise((resolve, reject) => {
    const req = (secure ? https : http).request(
      {
        method: init.method || 'GET',
        path: u.pathname + u.search,
        headers,
        createConnection: () => (secure ? tls.connect({ socket, servername: host }) : socket),
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            headers: res.headers,
            text: async () => text,
            json: async () => JSON.parse(text),
          });
        });
        res.on('error', reject);
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    if (init.signal) {
      if (init.signal.aborted) req.destroy(new Error('已取消'));
      else init.signal.addEventListener('abort', () => req.destroy(new Error('已取消')), { once: true });
    }
    if (body) req.write(body);
    req.end();
  });
}
