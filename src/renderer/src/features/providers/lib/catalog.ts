import type { ProviderBrand } from '@/domain';

const baseUrls: Partial<Record<ProviderBrand, string>> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
  google: 'https://generativelanguage.googleapis.com',
  xai: 'https://api.x.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://localhost:11434',
  mistral: 'https://api.mistral.ai/v1',
  deepseek: 'https://api.deepseek.com',
};

/** Placeholder for the optional base URL field. */
export function defaultBaseUrl(brand: ProviderBrand): string {
  return baseUrls[brand] ?? 'https://';
}

/** Providers that offer "sign in with your subscription" besides API keys. */
export function supportsSubscription(brand: ProviderBrand): boolean {
  return brand === 'anthropic' || brand === 'openai';
}
