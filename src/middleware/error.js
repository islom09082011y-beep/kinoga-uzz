export const notFound = (req, res) => res.status(404).json({ message: `Topilmadi: ${req.originalUrl}` });

const LABELS = {
  title: 'Nomi', year: 'Yil', imdbRating: 'IMDb reytingi', kinopoiskRating: 'Kinopoisk reytingi', duration: 'Davomiyligi', code: 'Bot kodi',
  description: 'Tavsif', name: 'Nomi', email: 'Email', rating: 'Reyting', password: 'Parol', owner: 'Huquq egasi', startDate: 'Boshlanish sanasi',
  endDate: 'Tugash sanasi', videoUrl: 'Video manbasi', subject: 'Mavzu', message: 'Xabar', category: 'Bo‘lim', status: 'Holat', number: 'Raqam',
  director: 'Rejissyor', country: 'Mamlakat', ageRating: 'Yosh chegarasi', quality: 'Sifat belgisi', permissions: 'Vakolatlar', language: 'Til',
};
// Mongoose'ning inglizcha standart xabarlarini o'zbekchaga o'giradi (o'zimiz yozgan o'zbekcha xabarlar o'zgarmaydi)
function uz(path, e) {
  const label = LABELS[path] || path;
  const p = e.properties || {};
  if (e.name === 'CastError') return `${label} noto‘g‘ri formatda kiritilgan`;
  if (!String(e.message).startsWith('Path `')) return e.message;
  switch (e.kind) {
    case 'min': return `${label} ${p.min} dan kichik bo‘lmasligi kerak (siz kiritdingiz: ${p.value})`;
    case 'max': return `${label} ${p.max} dan katta bo‘lmasligi kerak (siz kiritdingiz: ${p.value})`;
    case 'required': return `${label} majburiy`;
    case 'enum': return `${label} uchun noto‘g‘ri qiymat tanlangan`;
    case 'maxlength': return `${label} ${p.maxlength} belgidan oshmasligi kerak`;
    case 'minlength': return `${label} kamida ${p.minlength} belgi bo‘lishi kerak`;
    default: return `${label} noto‘g‘ri kiritilgan`;
  }
}
export function errorHandler(err, _req, res, _next) {
  let status = err.status || 500, message = err.message || 'Server xatosi', fields;
  if (err.name === 'ValidationError') {
    status = 400; fields = {};
    for (const [path, e] of Object.entries(err.errors)) fields[path.split('.')[0]] = uz(path, e);
    message = Object.values(fields).join('. ');
  } else if (err.name === 'CastError') { status = 400; message = `${LABELS[err.path] || 'Qiymat'} noto‘g‘ri formatda kiritilgan`; fields = { [err.path]: message }; }
  else if (err.code === 11000) { status = 409; const k = Object.keys(err.keyValue || {}).pop(); message = `${LABELS[k] || k} allaqachon mavjud, boshqasini kiriting`; fields = k ? { [k]: message } : undefined; }
  else if (err.name === 'MulterError') { status = 400; message = 'Fayl yuklashda xato: ' + err.message; }
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Server xatosi' : message, fields });
}
