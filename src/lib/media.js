// Foto menu di R2 (bucket MEDIA). Kunci: "<id usaha>/<id foto>" — id foto acak & tidak pernah berubah (immutable).
// MEDIA_URL = domain publik bucket (custom domain R2, di-cache Cloudflare, tanpa melewati Worker).
// Tanpa MEDIA_URL foto dilayani Worker dari R2 lewat /api/f/<id usaha>/<id foto>.
export const mediaKey = (tid, id) => `${Number(tid)}/${id}`;
export const mediaBase = env => String((env && env.MEDIA_URL) || '').replace(/\/+$/, '');
export const mediaUrl = (env, tid, id) => `${mediaBase(env) || '/api/f'}/${Number(tid)}/${id}`;
export const MEDIA_CACHE = 'public, max-age=31536000, immutable';

export function putMedia(env, tid, id, mime, bytes) {
    return env.MEDIA.put(mediaKey(tid, id), bytes, { httpMetadata: { contentType: mime, cacheControl: MEDIA_CACHE } });
}
