import { useSite } from '../context';
import { DocPage } from './Docs';
import { StickerGallery } from '../StickerGallery';

export function TemplatesPage() {
  const { c } = useSite();
  return (
    <DocPage title={c.templatesPage.title} lead={c.templatesPage.sub} testid="page-templates" wide>
      <StickerGallery />
    </DocPage>
  );
}
