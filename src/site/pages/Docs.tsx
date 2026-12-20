import { AlertTriangle, ArrowUpRight, CheckCircle2, MonitorDown, ShieldAlert, Smartphone, WifiOff } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { getPwa, getPwaServer, promptInstall, subscribePwa } from '../../lib/pwa';
import { useSite } from '../context';
import { cx, GhostLink, PrimaryLink } from '../Chrome';
import { STUDIO, pathFor } from '../routes';
import { guideAr, guideEn } from '../../lib/guideCopy';

/** Shared frame for text pages: a calm header with a soft emerald glow, readable measure. */
export function DocPage({ title, lead, meta, children, testid, wide }: { title: string; lead?: string; meta?: string; children: React.ReactNode; testid: string; wide?: boolean }) {
  return (
    <article className="relative" data-testid={testid}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_80%_at_50%_0%,rgb(47_224_160/0.16),transparent_70%)]" />
      <header className={`safe-x relative mx-auto pt-36 pb-10 sm:pt-44 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>
        <h1 className="display text-4xl font-bold sm:text-5xl">{title}</h1>
        {lead && <p className="mt-5 text-lg leading-relaxed text-ink-2">{lead}</p>}
        {meta && <p className="mt-4 text-sm text-mute">{meta}</p>}
      </header>
      <div className={`safe-x relative mx-auto pb-24 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>{children}</div>
    </article>
  );
}

function Sections({ items }: { items: string[][] }) {
  return (
    <div className="flex flex-col gap-9">
      {items.map(([h, p]) => (
        <section key={h}>
          <h2 className="display mb-3 text-xl font-semibold">{h}</h2>
          <p className="leading-[1.9] text-ink-2">{p}</p>
        </section>
      ))}
    </div>
  );
}

export function PrivacyPage() {
  const { c } = useSite();
  return (
    <DocPage title={c.privacyPage.title} meta={c.privacyPage.updated} testid="page-privacy">
      <Sections items={c.privacyPage.sections} />
    </DocPage>
  );
}

export function TermsPage() {
  const { c } = useSite();
  return (
    <DocPage title={c.termsPage.title} meta={c.termsPage.updated} testid="page-terms">
      <Sections items={c.termsPage.sections} />
    </DocPage>
  );
}

export function AboutPage() {
  const { c } = useSite();
  return (
    <DocPage title={c.aboutPage.title} lead={c.aboutPage.lead} testid="page-about">
      <Sections items={c.aboutPage.sections} />
      <section className="mt-14">
        <h2 className="display mb-4 text-xl font-semibold">{c.aboutPage.creditsTitle}</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-panel/50">
          {c.aboutPage.credits.map(([name, lic, url]) => (
            <li key={name}>
              <a href={url} rel="noopener" className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-emerald/5">
                <span className="font-medium">{name}</span>
                <span className="ltr flex items-center gap-1.5 text-sm text-mute">
                  {lic} <ArrowUpRight size={14} aria-hidden="true" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </DocPage>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {items.map((s, i) => (
        <li key={i} className="flex gap-4 rounded-2xl border border-line bg-panel/50 p-4">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald/15 font-display text-sm font-bold text-emerald">{i + 1}</span>
          <span className="leading-relaxed text-ink-2">{s}</span>
        </li>
      ))}
    </ol>
  );
}

function InstallSection() {
  const { c, lang } = useSite();
  const k = c.guidePage.install;
  const pwa = useSyncExternalStore(subscribePwa, getPwa, getPwaServer);
  return (
    <section className="mt-14 scroll-mt-28" id="install" data-testid="install">
      <h2 className="display mb-2 text-2xl font-semibold">{k.title}</h2>
      <p className="mb-5 text-ink-2">{k.lead}</p>
      {pwa.installed ? (
        <p className="mb-5 flex items-center gap-2 font-medium text-emerald" data-testid="install-done">
          <CheckCircle2 size={18} aria-hidden="true" /> {k.installed}
        </p>
      ) : (
        pwa.canInstall && (
          <button
            type="button"
            onClick={() => void promptInstall()}
            className="mb-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-emerald px-6 font-display font-semibold text-on-emerald"
            data-testid="install-button"
          >
            <MonitorDown size={18} aria-hidden="true" /> {k.button}
          </button>
        )
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="mb-3 font-display font-semibold">{lang === 'ar' ? 'آيفون وآيباد' : 'iPhone and iPad'}</h3>
          <Steps items={k.ios} />
        </div>
        <div>
          <h3 className="mb-3 font-display font-semibold">{lang === 'ar' ? 'أندرويد' : 'Android'}</h3>
          <Steps items={k.android} />
        </div>
      </div>
      <p className="mt-4 text-[15px] text-ink-2">{k.desktop}</p>
      <p className="mt-4 flex gap-2.5 text-[15px] leading-relaxed text-ink-2">
        <WifiOff size={18} className="mt-1 shrink-0 text-emerald" aria-hidden="true" /> {k.offline}
      </p>
      <p className="mt-3 flex gap-2.5 rounded-2xl border border-sun/30 bg-sun/8 p-4 text-[15px] leading-relaxed text-ink-2" data-testid="install-note">
        <ShieldAlert size={18} className="mt-1 shrink-0 text-sun" aria-hidden="true" /> {k.note}
      </p>
    </section>
  );
}

export function GuidePage() {
  const { c, lang } = useSite();
  const g = lang === 'ar' ? guideAr : guideEn;
  const [os, setOs] = useState<'ios' | 'android'>('ios');
  const tab = (id: 'ios' | 'android', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={os === id}
      onClick={() => setOs(id)}
      className={cx('flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-medium transition-colors', os === id ? 'bg-emerald text-on-emerald' : 'text-ink-2 hover:text-ink')}
      data-testid={`guide-${id}`}
    >
      <Smartphone size={17} aria-hidden="true" /> {label}
    </button>
  );
  return (
    <DocPage title={c.guidePage.title} lead={c.guidePage.sub} testid="page-guide">
      <section>
        <h2 className="display mb-4 text-2xl font-semibold">{c.guidePage.studioTitle}</h2>
        <Steps items={c.guidePage.studioSteps} />
      </section>
      <section className="mt-14 scroll-mt-28" id="whatsapp">
        <h2 className="display mb-2 text-2xl font-semibold">{c.guidePage.whatsappTitle}</h2>
        <p className="mb-4 text-ink-2">{g.guideVideoTitle}</p>
        <div role="tablist" className="mb-4 flex gap-1 rounded-full border border-line bg-panel/50 p-1">
          {tab('ios', lang === 'ar' ? 'آيفون' : 'iPhone')}
          {tab('android', lang === 'ar' ? 'أندرويد' : 'Android')}
        </div>
        <div role="tabpanel">
          <Steps items={os === 'ios' ? g.guideVideoIos : g.guideVideoAndroid} />
        </div>
        <p className="mt-4 flex gap-2.5 rounded-2xl border border-sun/30 bg-sun/8 p-4 text-[15px] leading-relaxed text-ink-2">
          <AlertTriangle size={18} className="mt-1 shrink-0 text-sun" aria-hidden="true" /> {g.guideMp4Warn}
        </p>
      </section>
      <section className="mt-14">
        <h2 className="display mb-4 text-xl font-semibold">{g.guideStillTitle}</h2>
        <Steps items={g.guideStill} />
        <p className="mt-3 text-[15px] text-mute">{g.guideStillAlt}</p>
      </section>
      <section className="mt-14" id="no-sound-button">
        <h2 className="display mb-4 text-xl font-semibold">{g.speakerTitle}</h2>
        <ul className="flex list-disc flex-col gap-2 ps-5 leading-relaxed text-ink-2">
          {g.speakerBody.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-mute">{g.speakerNote}</p>
      </section>
      <InstallSection />
      <section className="mt-14">
        <h2 className="display mb-4 text-xl font-semibold">{c.guidePage.formatsTitle}</h2>
        <dl className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-panel/50">
          {c.guidePage.formats.map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:gap-6">
              <dt className="font-semibold sm:w-48 sm:shrink-0">{k}</dt>
              <dd className="text-ink-2">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="mt-14 flex flex-wrap gap-3">
        <PrimaryLink href={STUDIO}>{c.guidePage.tryCta}</PrimaryLink>
        <GhostLink href={`${pathFor('home', lang)}#faq`}>{c.nav.faq}</GhostLink>
      </div>
    </DocPage>
  );
}

export function NotFoundPage() {
  const { c, lang } = useSite();
  return (
    <DocPage title={c.notFound.title} lead={c.notFound.text} testid="page-404">
      <div className="flex flex-wrap gap-3">
        <PrimaryLink href={pathFor('home', lang)}>{c.notFound.home}</PrimaryLink>
        <GhostLink href={STUDIO}>{c.notFound.studio}</GhostLink>
      </div>
    </DocPage>
  );
}
