import { Hero } from '../home/Hero';
import { Showcase } from '../home/Showcase';
import { Features } from '../home/Features';
import { Faq, Finale, Free, HowItWorks, Playground, Privacy } from '../home/Sections';
import { HomeCommunity } from './CommunityPages';

export function HomePage() {
  return (
    <div data-testid="page-home">
      <Hero />
      <Showcase />
      <Features />
      <HowItWorks />
      <Playground />
      <HomeCommunity />
      <Free />
      <Privacy />
      <Faq />
      <Finale />
    </div>
  );
}
