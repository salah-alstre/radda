// "Edit a copy": a community sticker opens in the studio as a new, independent, private project.
// The original post is never touched; the copy is only posted again if the visitor chooses to.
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
export async function openRemix(id: string, loadFile: LoadFile, signal?: AbortSignal): Promise<boolean> {
  const { post } = await getPost(id, signal);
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
