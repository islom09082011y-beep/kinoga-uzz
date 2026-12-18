import fs from 'fs';
import path from 'path';

// Yuklangan fayllar (poster, avatar, video). Loyiha papkasidan TASHQARIDA saqlash tavsiya etiladi:
// UPLOAD_DIR=D:/kino-uploads  — shunda loyihani yangi versiya bilan almashtirganda fayllar yo'qolmaydi.
export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || 'uploads');
export const VIDEO_DIR = path.join(UPLOAD_DIR, 'videos');
export const TRAILER_DIR = path.join(UPLOAD_DIR, 'trailers'); // treylerlar OMMAVIY (himoyasiz) papkada
export const TMP_DIR = path.join(UPLOAD_DIR, '.tmp');
for (const d of [UPLOAD_DIR, VIDEO_DIR, TRAILER_DIR, TMP_DIR]) fs.mkdirSync(d, { recursive: true });
