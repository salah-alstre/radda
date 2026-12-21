// Shared between the browser and the community server functions. No runtime dependencies.

export const COMMUNITY_CATEGORIES = ['funny', 'reactions', 'gaming', 'animals', 'celebration'] as const;
export type CommunityCategory = (typeof COMMUNITY_CATEGORIES)[number];
export type CommunitySort = 'new' | 'trending' | 'used';
export type PostStatus = 'pending' | 'published' | 'hidden' | 'removed' | 'unpublished';
export type ReportReason = 'privacy' | 'harassment' | 'harmful' | 'spam' | 'rights' | 'owner-request' | 'other';
export const REPORT_REASONS: ReportReason[] = ['privacy', 'harassment', 'harmful', 'spam', 'rights', 'owner-request', 'other'];
export type UseKind = 'download' | 'remix' | 'share';
/**
 * sticker: opaque MP4 (picture + sound). poster: still preview image. base: MP4 without the editable
 * text layers. alpha: WebP with real transparency (still or animated), for transparent stickers.
 * sound: M4A that plays with `alpha` (WebP cannot carry sound). A post has a sticker or an alpha.
 */
export type MediaKind = 'sticker' | 'poster' | 'base' | 'alpha' | 'sound';
export const MEDIA_KINDS: MediaKind[] = ['sticker', 'poster', 'base', 'alpha', 'sound'];

/** Version of the public representation (files + captions layout). 2 adds transparent posts (alpha + sound). */
export const REP_VERSION = 1;
export const REP_VERSION_ALPHA = 2;
/** Version of the consent text the publisher accepted. */
export const CONSENT_VERSION = 1;

export const LIMITS = {
  titleMax: 60,
  tagMax: 24,
  tagsMax: 5,
  captionsMax: 4,
  captionTextMax: 80,
  stickerBytes: 3 * 1024 * 1024,
  posterBytes: 200 * 1024,
  alphaBytes: 500 * 1024,
  soundBytes: 400 * 1024,
  durationMs: 10_500,
  reportDetailsMax: 1000,
  pageSize: 24,
} as const;

/** Text layer a publisher chose to keep editable (built-in fonts and styles only). */
export interface PublicCaption {
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
  strokeColor: string;
  stroke: number;
  rotation: number;
  font: string;
  bold: boolean;
  /** Entrance animation id (validated as a short slug; unknown ids fall back to none). */
  animIn: string | null;
}

/** What anyone can see about a published post: an allowlist, never owner or storage data. */
export interface PublicPost {
  publicId: string;
  title: string;
  category: CommunityCategory;
  tags: string[];
  durationMs: number;
  hasSound: boolean;
  likes: number;
  uses: number;
  publishedAt: string;
  featured: boolean;
  /** The parent post, only while it is itself public. */
  parent: { publicId: string; title: string } | null;
  /** `sticker` is '' for a transparent post (it has `alpha`, and `sound` when it has sound). */
  media: { sticker: string; poster: string; base: string | null; alpha?: string | null; sound?: string | null };
  sizes: { sticker: number; alpha?: number; sound?: number };
  captions: PublicCaption[] | null;
  repVersion: number;
}

export interface FeedPage {
  posts: PublicPost[];
  next: string | null;
}

export interface MyPost extends PublicPost {
  status: PostStatus;
}

export interface CommunityStatus {
  available: boolean;
  uploadsPaused: boolean;
  reviewRequired: boolean;
  /** Test/local backend: posts here are not shared with the public site. */
  local: boolean;
  /** A preview deployment: the community there is read-only (it shares production's data). */
  preview?: boolean;
}

export interface UploadRequest {
  clientKey: string;
  title: string;
  category: CommunityCategory;
  tags: string[];
  durationMs: number;
  hasSound: boolean;
  files: Partial<Record<MediaKind, { size: number; sha256: string; type: string }>>;
  captions: PublicCaption[] | null;
  parentPublicId: string | null;
  consent: { version: number; rights: true; publicReuse: true };
}

export interface UploadState {
  uploadId: string;
  status: 'open' | 'published' | 'cancelled';
  received: MediaKind[];
  post?: { publicId: string; status: PostStatus };
}

export interface PublishResult {
  publicId: string;
  status: PostStatus;
  /** Shown once; only a verifier is stored. Null when it was already issued for this post. */
  recoveryCode: string | null;
}

export type CommunityErrorCode =
  | 'unavailable'
  | 'paused'
  | 'quota'
  | 'rate'
  | 'invalid'
  | 'invalid-media'
  | 'not-found'
  | 'forbidden'
  | 'conflict'
  | 'too-large'
  | 'network'
  | 'unknown';

/**
 * Arabic/English search normalisation: strips diacritics and tatweel, unifies alef/yaa/taa
 * marbuta/hamza seats and Persian/Urdu letter forms, lowercases Latin. Display text is untouched.
 */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '') // harakat, tanween, shadda, sukun, Quranic marks
    .replace(/\u0640/g, '') // tatweel
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673]/g, '\u0627') // آ أ إ ٱ → ا
    .replace(/\u0649|\u06CC|\u064A/g, '\u064A') // ى ی → ي
    .replace(/\u0629/g, '\u0647') // ة → ه
    .replace(/\u0624/g, '\u0648') // ؤ → و
    .replace(/\u0626/g, '\u064A') // ئ → ي
    .replace(/\u06A9/g, '\u0643') // ک → ك
    .replace(/[^\p{L}\p{N}#]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Short random public ids (base58, no look-alike characters). */
export const PUBLIC_ID_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const PUBLIC_ID_RE = /^[1-9A-HJ-NP-Za-km-z]{10,16}$/;
