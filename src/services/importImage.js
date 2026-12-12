import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { Agent, fetch as ufetch } from 'undici';
import { UPLOAD_DIR } from '../config/paths.js';
import { ApiError } from '../utils/helpers.js';

const isPrivate = (ip) => {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::' || v.startsWith('fe80') || v.startsWith('fc') || v.startsWith('fd')) return true;
    const m = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return m ? isPrivate(m[1]) : false;
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/** Tashqi rasm havolasini serverga saqlaydi (hotlink to'sig'idan saqlaydi). Ichki tarmoq manzillari (SSRF) taqiqlangan. */
export async function importImage(url, { allowPrivate = false, maxBytes = 8 * 1024 * 1024 } = {}) {
  let u;
  try { u = new URL(url); } catch { throw new ApiError(400, 'Rasm havolasi noto‘g‘ri'); }
  if (!/^https?:$/.test(u.protocol)) throw new ApiError(400, 'Faqat http/https havolalar');
  const dispatcher = new Agent({
    connect: {
      lookup(hostname, options, cb) {
        dns.lookup(hostname, { all: true }).then((addrs) => {
          if (!allowPrivate && addrs.some((a) => isPrivate(a.address))) return cb(new Error('private'));
          return options.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
        }, cb);
      },
    },
  });
  let cur = u;
  for (let hop = 0; hop < 4; hop++) {
    if (!allowPrivate && net.isIP(cur.hostname.replace(/^\[|\]$/g, '')) && isPrivate(cur.hostname.replace(/^\[|\]$/g, ''))) throw new ApiError(400, 'Bu manzildan rasm olib bo‘lmaydi');
    let res;
    try {
      res = await ufetch(cur, { dispatcher, redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; KinoBot)', accept: 'image/*' } });
    } catch (e) {
      throw new ApiError(400, /private/.test(String(e?.cause?.message || e.message)) ? 'Bu manzildan rasm olib bo‘lmaydi' : 'Rasmni yuklab bo‘lmadi (sayt javob bermadi)');
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur); continue; }
    if (!res.ok) throw new ApiError(400, `Rasmni yuklab bo‘lmadi (HTTP ${res.status})`);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = EXT[type];
    if (!ext) throw new ApiError(400, 'Havola rasm emas (faqat JPG, PNG, WEBP)');
    const chunks = []; let size = 0;
    for await (const c of res.body) { size += c.length; if (size > maxBytes) throw new ApiError(400, 'Rasm juda katta (8 MB dan oshmasin)'); chunks.push(c); }
    const name = `import_${crypto.randomBytes(10).toString('hex')}${ext}`;
    await fs.promises.writeFile(path.join(UPLOAD_DIR, name), Buffer.concat(chunks));
    return `/uploads/${name}`;
  }
  throw new ApiError(400, 'Havola juda ko‘p marta yo‘naltirilgan');
}
