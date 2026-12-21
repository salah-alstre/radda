// "Edit a copy": a community sticker opens in the studio as a new, independent, private project.
// The original post is never touched; the copy is only posted again if the visitor chooses to.
import { decodeAudioFile } from './audioExtract';
import { fetchMedia, getPost, recordUse } from './community';
import { PUBLIC_ID_RE } from './communityTypes';
import { fromPublicCaption } from './publicRep';
import type { AudioClip, EditState } from './types';

type LoadFile = (file: File | Blob, name: string, prepare?: (e: EditState) => { edit: EditState; clips: AudioClip[] }) => Promise<void>;

export const remixIdFrom = (search: string) => {
  const id = new URLSearchParams(search).get('remix');
  return id && PUBLIC_ID_RE.test(id) ? id : null;
};

/** Resolves true once the copy is open in the editor. */
export async function openRemix(id: string, loadFile: LoadFile, signal?: AbortSignal, lowMemory = false): Promise<boolean> {
  const { post } = await getPost(id, signal);
  // A transparent post opens as its transparent picture with its sound as the main sound, so the
  // copy stays transparent (nothing is keyed out or flattened).
  if (post.media.alpha) {
    const webp = await fetchMedia(post.media.alpha, signal);
    let clip: AudioClip | null = null;
    if (post.media.sound) {
      const blob = new File([await fetchMedia(post.media.sound, signal)], `radda-${id}-sound.m4a`, { type: 'audio/mp4' });
      clip = { id: `remix-${id}`, origin: 'file', name: blob.name, pcm: await decodeAudioFile(blob, blob.name, lowMemory), blob };
    }
    let opened = false;
    await loadFile(new File([webp], `radda-${id}.webp`, { type: 'image/webp' }), `radda-${id}.webp`, (e) => {
      opened = true;
      return { edit: { ...e, remixOf: id, audio: clip ? { ...e.audio, clipId: clip.id, start: 0, offset: 0 } : e.audio }, clips: clip ? [clip] : [] };
    });
    if (opened) void recordUse(id, 'remix');
    return opened;
  }
  // With editable text the clean base is opened and the text comes back as real layers.
  const editable = !!(post.captions?.length && post.media.base);
  const blob = await fetchMedia(editable ? post.media.base! : post.media.sticker, signal);
  let opened = false;
  await loadFile(new File([blob], `radda-${id}.mp4`, { type: 'video/mp4' }), `radda-${id}.mp4`, (e) => {
    opened = true;
    return { edit: { ...e, remixOf: id, captions: editable ? post.captions!.map(fromPublicCaption) : e.captions }, clips: [] };
  });
  if (opened) void recordUse(id, 'remix');
  return opened;
}
