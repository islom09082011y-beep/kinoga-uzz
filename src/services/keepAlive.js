/**
 * Render (bepul tarif) server 15 daqiqa so'rovsiz qolsa "uxlab" qoladi va keyingi so'rov 30–60 soniya kutadi.
 * Server o'ziga har 10 daqiqada /health so'rovini yuborib, uyg'oq turadi. Render RENDER_EXTERNAL_URL ni o'zi beradi;
 * boshqa hostingda KEEP_ALIVE_URL=https://sizning-backend.onrender.com yozing.
 */
export function startKeepAlive() {
  const url = (process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  if (!url || process.env.KEEP_ALIVE === 'off') return;
  const ms = (+process.env.KEEP_ALIVE_SEC > 0 ? +process.env.KEEP_ALIVE_SEC : 600) * 1000;
  const ping = () => fetch(`${url}/health`, { signal: AbortSignal.timeout(25_000) }).catch(() => {});
  setInterval(ping, ms).unref();
  console.log(`⏰ Uyg‘oq turish yoqildi: ${url}/health har ${Math.round(ms / 60000) || ms / 1000 + ' s'} ${ms >= 60000 ? 'daqiqada' : ''}`);
}
