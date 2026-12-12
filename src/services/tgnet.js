import dns from 'dns';
import { Agent, ProxyAgent, fetch as undiciFetch, FormData } from 'undici';

// Windows/ba'zi tarmoqlarda IPv6 sekin: IPv4 birinchi sinab ko'riladi
dns.setDefaultResultOrder('ipv4first');
export { FormData };

const timeouts = { headersTimeout: 15 * 60_000, bodyTimeout: 15 * 60_000, keepAliveTimeout: 20_000 };
let dispatcher;
function getDispatcher() {
  if (dispatcher) return dispatcher;
  // TELEGRAM_PROXY=http://host:port — Telegram to'sib qo'yilgan tarmoqlar uchun
  dispatcher = process.env.TELEGRAM_PROXY
    ? new ProxyAgent({ uri: process.env.TELEGRAM_PROXY, ...timeouts })
    : new Agent({ ...timeouts, connect: { timeout: 30_000, autoSelectFamilyAttemptTimeout: 2000 } });
  return dispatcher;
}
export const tgFetch = (url, init = {}) => undiciFetch(url, { ...init, dispatcher: getDispatcher() });
export const netCode = (e) => e?.cause?.code || e?.cause?.errors?.[0]?.code || e?.code || '';
export const NET_HELP = 'Telegram serveriga ulanib bo‘lmayapti. O‘zbekistonda api.telegram.org ba’zan sekin yoki to‘siqli bo‘ladi: kompyuterda VPN yoqing yoki backend/.env ga TELEGRAM_PROXY=http://host:port yozing.';
