import { useState } from 'react';
import { AlertTriangle, Apple, Smartphone } from 'lucide-react';
import { useI18n } from '../i18n';
import { Modal, Segmented } from './ui';

function guessPlatform(): 'ios' | 'android' {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  return 'ios';
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="flex flex-col gap-2">
      {items.map((s, i) => (
        <li key={i} className="flex gap-3 text-[15px] leading-relaxed">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-mint text-sm font-extrabold text-on-mint">{i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function VideoGuide() {
  const { t } = useI18n();
  const [p, setP] = useState(guessPlatform);
  return (
    <section className="flex flex-col gap-3" data-testid="guide-video">
      <h3 className="text-base font-extrabold">{t.guideVideoTitle}</h3>
      <Segmented
        label={t.guideVideoTitle}
        value={p}
        onChange={setP}
        options={[
          { value: 'ios', label: <span className="inline-flex items-center gap-1"><Apple size={16} /> {t.iphone}</span> },
          { value: 'android', label: <span className="inline-flex items-center gap-1"><Smartphone size={16} /> {t.android}</span> },
        ]}
      />
      <Steps items={p === 'ios' ? t.guideVideoIos : t.guideVideoAndroid} />
      <p className="flex gap-2 rounded-2xl bg-warn/10 p-3 text-sm text-ink">
        <AlertTriangle size={18} className="shrink-0 text-warn" /> {t.guideMp4Warn}
      </p>
    </section>
  );
}

export function StillGuide() {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-3" data-testid="guide-still">
      <h3 className="text-base font-extrabold">{t.guideStillTitle}</h3>
      <Steps items={t.guideStill} />
      <p className="rounded-2xl bg-paper-2 p-3 text-sm">{t.guideStillAlt}</p>
    </section>
  );
}

export function SpeakerHelp() {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-3" data-testid="speaker-help">
      <ul className="flex list-disc flex-col gap-2 ps-5 text-[15px] leading-relaxed">
        {t.speakerBody.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
      <p className="text-sm text-mute">{t.speakerNote}</p>
    </section>
  );
}

export function HelpModals({ which, onClose }: { which: 'how' | 'speaker' | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <Modal open={which === 'how'} onClose={onClose} title={t.howToSend} closeLabel={t.close}>
        <div className="flex flex-col gap-6">
          <VideoGuide />
          <StillGuide />
        </div>
      </Modal>
      <Modal open={which === 'speaker'} onClose={onClose} title={t.speakerTitle} closeLabel={t.close}>
        <SpeakerHelp />
      </Modal>
    </>
  );
}
