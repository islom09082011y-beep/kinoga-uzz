import { Router } from 'express';
import { protect, optionalAuth, requireRole, requirePerm } from '../middleware/auth.js';
import { authLimiter, maintenanceGuard } from '../middleware/security.js';
import * as auth from '../controllers/auth.js';
import * as a from '../controllers/admin.js';
import * as pub from '../controllers/public.js';
import * as me from '../controllers/me.js';
import * as d from '../controllers/director.js';
import * as site from '../controllers/site.js';
import * as up from '../controllers/uploads.js';
import * as media from '../controllers/media.js';
import rateLimit from 'express-rate-limit';
const formLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 15, standardHeaders: true, legacyHeaders: false, message: { message: 'Juda ko‘p murojaat yuborildi. Keyinroq urinib ko‘ring.' } });

const r = Router();

// ---- Auth ----
r.post('/auth/register', authLimiter, auth.register);
r.post('/auth/login', authLimiter, auth.login);
r.post('/auth/google', authLimiter, auth.googleLogin);
r.post('/auth/telegram', authLimiter, auth.telegramLogin);
r.get('/auth/session', auth.session);
r.post('/auth/refresh', auth.refresh);
r.post('/auth/logout', auth.logout);
r.get('/auth/me', protect, auth.me);
r.post('/auth/2fa/setup', protect, auth.setup2FA);
r.post('/auth/2fa/enable', protect, auth.enable2FA);
r.post('/auth/2fa/disable', protect, auth.disable2FA);

// ---- Public (texnik xizmat rejimida faqat xodimlar uchun) ----
r.get('/public/settings', pub.settings);
r.use('/public', optionalAuth, maintenanceGuard);
r.get('/public/genres', pub.genres);
r.get('/public/home', pub.home);
r.get('/public/browse', pub.browse);
r.get('/public/content/:kind/:id', pub.details);
r.get('/public/reviews', pub.reviews);
r.get('/public/films', site.films);
r.get('/public/collections', site.collections);
r.get('/public/comments/:slug', site.commentsOf);
r.post('/public/forms/:kind', formLimiter, site.submitForm);

// ---- Foydalanuvchi ----
const u = Router();
u.use(protect, maintenanceGuard);
u.get('/state', site.state);
u.get('/watch/:slug', site.watch);
u.post('/fav', site.toggleFavorite);
u.post('/history', site.historyAdd); u.delete('/history', site.historyClear); u.delete('/history/:slug', site.historyRemove);
u.post('/progress', site.progressSave); u.delete('/progress/:slug', site.progressRemove);
u.post('/rating', site.rate); u.post('/reaction', site.react);
u.get('/comments', site.myComments); u.post('/comments', site.commentCreate);
u.patch('/comments/:id', site.commentUpdate); u.delete('/comments/:id', site.commentDelete); u.post('/comments/:id/report', site.commentReport);
u.post('/avatar', (req, res, next) => site.avatarUploader(req, res, (e) => (e ? next(e) : site.avatarSave(req, res, next))));
u.delete('/', site.deleteAccount);
u.get('/watch/:kind/:id', me.watchSource);
u.post('/watch/start', me.watchStart);
u.post('/watch/progress', me.watchProgress);
u.get('/history', me.history);
u.get('/favorites', me.favorites);
u.post('/favorites/toggle', me.toggleFavorite);
u.post('/reviews', me.postReview);
u.post('/reviews/:id/report', me.reportReview);
u.get('/tickets', me.myTickets);
u.post('/tickets', me.createTicket);
u.get('/subscription', me.mySubscription);
u.post('/subscribe', me.subscribe);
u.patch('/profile', me.updateProfile);
u.post('/password', me.changePassword);
r.use('/me', u);

// ---- Admin va Direktor umumiy (vakolat bo'yicha) ----
const adm = Router();
adm.use(protect, requireRole('admin', 'director'));
adm.get('/dashboard', a.adminDashboard);
adm.get('/storage', a.storageInfo);
const videoPerm = (req, res, next) => (req.user.role === 'director' || req.user.permissions.some((p) => ['movies', 'series'].includes(p)) ? next() : res.status(403).json({ message: 'Video yuklash uchun vakolat yo‘q' }));
adm.post('/upload-video/init', videoPerm, up.videoInit);
adm.get('/upload-video/:id', videoPerm, up.videoStatus);
adm.put('/upload-video/:id', videoPerm, up.videoChunk);
adm.post('/upload-video/:id/complete', videoPerm, up.videoComplete);
adm.post('/import-image', up.importImageRoute);
adm.get('/media', videoPerm, media.list);
adm.delete('/media', videoPerm, media.remove);
adm.post('/upload-video', videoPerm, (req, res, next) => a.videoUploader(req, res, (e) => (e ? next(e) : a.videoDone(req, res, next))));
adm.get('/telegram/status', a.tgStatus); adm.post('/telegram/test', a.tgTest);
adm.post('/movies/:id/telegram', requirePerm('movies'), a.pushMovie);
adm.post('/episodes/:id/telegram', requirePerm('series'), a.pushEpisode);
adm.post('/upload', (req, res, next) => a.uploader(req, res, (e) => (e ? next(e) : a.uploadDone(req, res))));
const mount = (path, perm, c, extra) => {
  const x = Router(); x.use(requirePerm(perm));
  x.get('/', c.list); x.post('/', c.create); x.get('/:id', c.get);
  x.patch('/:id', extra || c.update); x.delete('/:id', c.remove);
  adm.use(path, x);
};
mount('/movies', 'movies', a.movies);
mount('/series', 'series', a.series);
mount('/seasons', 'series', a.seasons);
mount('/episodes', 'series', a.episodes);
mount('/genres', 'genres', a.genres);
mount('/licenses', 'licenses', a.licenses);
mount('/reviews', 'reviews', a.reviews, a.updateReview);
mount('/tickets', 'tickets', a.tickets);
mount('/comments', 'reviews', a.comments, a.updateComment);
mount('/collections', 'movies', a.collectionsCrud);
adm.post('/tickets/:id/reply', requirePerm('tickets'), a.replyTicket);
r.use('/admin', adm);

// ---- Faqat direktor ----
const dir = Router();
dir.use(protect, requireRole('director'));
dir.get('/dashboard', d.dashboard);
dir.get('/admins', d.adminsList); dir.post('/admins', d.adminCreate);
dir.patch('/admins/:id', d.adminUpdate); dir.delete('/admins/:id', d.adminDelete);
dir.get('/users', d.usersList); dir.get('/users/:id', d.userDetail); dir.patch('/users/:id/status', d.userStatus);
dir.get('/payments', d.paymentsList);
dir.patch('/payments/:id/approve', d.paymentDecide(true)); dir.patch('/payments/:id/reject', d.paymentDecide(false));
dir.get('/subscriptions', d.subscriptionsList);
dir.get('/analytics', d.analytics);
dir.get('/activity', d.activityList);
dir.get('/settings', d.getSettings); dir.put('/settings', d.putSettings);
r.use('/director', dir);

export default r;
