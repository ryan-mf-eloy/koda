import type { ProviderBrand } from '@/domain';
import { BrandIcon, ProviderIcon, brandLabel, type IntegrationBrand } from '@/design-system/brands';
import { Specimen } from '../components/Specimen';
import type { GallerySection } from '../section';

const providers: ProviderBrand[] = [
  'anthropic',
  'openai',
  'google',
  'xai',
  'openrouter',
  'ollama',
  'mistral',
  'deepseek',
  'custom',
];
const integrations: (IntegrationBrand | 'acme-crm')[] = [
  'github',
  'gitlab',
  'linear',
  'jira',
  'slack',
  'discord',
  'gmail',
  'google-calendar',
  'google-drive',
  'notion',
  'figma',
  'sentry',
  'vercel',
  'postgres',
  'stripe',
  'telegram',
  'mcp',
  'webhook',
  'acme-crm',
];

function Tile({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex w-24 flex-col items-center gap-2">
      <div className="flex size-10 items-center justify-center rounded-lg border border-line bg-raised text-fg">
        {children}
      </div>
      <span className="text-2xs text-fg-muted">{name}</span>
    </div>
  );
}

function Brands() {
  return (
    <div className="flex flex-col gap-6">
      <Specimen
        title="ProviderIcon"
        description="Original monochrome glyphs (not vendor logos). currentColor, 16px grid."
      >
        {providers.map((brand) => (
          <Tile key={brand} name={brandLabel(brand)}>
            <ProviderIcon brand={brand} />
          </Tile>
        ))}
      </Specimen>
      <Specimen title="BrandIcon" description="Integrations. Unknown keys fall back to a monogram.">
        {integrations.map((brand) => (
          <Tile key={brand} name={brandLabel(brand)}>
            <BrandIcon brand={brand} />
          </Tile>
        ))}
      </Specimen>
      <Specimen title="Sizes and color">
        {[14, 16, 20, 24, 32].map((size) => (
          <ProviderIcon key={size} brand="anthropic" size={size} />
        ))}
        <span className="flex items-center gap-2 text-sm text-fg-muted">
          <BrandIcon brand="github" size={14} /> acme/web
        </span>
        <span className="flex items-center gap-2 text-sm text-success">
          <BrandIcon brand="slack" /> Connected
        </span>
      </Specimen>
    </div>
  );
}

export const section: GallerySection = {
  id: 'brands',
  title: 'Brands',
  order: 65,
  Component: Brands,
};
