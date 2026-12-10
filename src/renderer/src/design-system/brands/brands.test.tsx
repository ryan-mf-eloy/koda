import { render } from '@testing-library/react';
import { BrandIcon, ModelIcon, ProviderIcon, brandColor, brandLabel, modelFamily } from '.';

describe('modelFamily', () => {
  it.each([
    ['claude-opus-5-5', 'claude'],
    ['gpt-6-mini', 'gpt'],
    ['grok-4.7-fast', 'grok'],
    ['gemini-3.5-flash', 'gemini'],
    ['meta-llama/llama-4-maverick', 'llama'],
    ['llama4:8b', 'llama'],
    ['qwen3-coder:32b', 'qwen'],
    ['deepseek/deepseek-v4', 'deepseek'],
    ['codestral-3', 'mistral'],
    ['my-finetune', undefined],
  ])('%s → %s', (id, family) => {
    expect(modelFamily(id)).toBe(family);
  });
});

describe('brandColor', () => {
  it('returns the package hex for chromatic brands', () => {
    expect(brandColor('gitlab')).toMatch(/^#[0-9A-F]{6}$/i);
    expect(brandColor('claude')).toBe(brandColor('anthropic'));
  });
  it('returns undefined for monochrome or unknown brands', () => {
    expect(brandColor('github')).toBeUndefined();
    expect(brandColor('openai')).toBeUndefined();
    expect(brandColor('acme')).toBeUndefined();
  });
});

describe('icons', () => {
  it('labels logos and falls back to a monogram', () => {
    const { getByRole } = render(
      <>
        <ProviderIcon brand="anthropic" />
        <ModelIcon model="gemini-3.5-pro" />
        <BrandIcon brand="slack" />
        <BrandIcon brand="internal-api" />
      </>,
    );
    expect(getByRole('img', { name: 'Anthropic' })).toBeInTheDocument();
    expect(getByRole('img', { name: 'Gemini' })).toBeInTheDocument();
    expect(getByRole('img', { name: 'Slack' }).querySelector('path')).not.toBeNull();
    expect(getByRole('img', { name: 'Internal Api' }).querySelector('text')?.textContent).toBe('I');
  });
  it('gives each coloured instance its own gradient ids', () => {
    const { container } = render(
      <>
        <ModelIcon model="gemini-3.5-pro" color />
        <ModelIcon model="gemini-3.5-pro" color />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some((id) => id.startsWith('lobe-icons-'))).toBe(false);
  });
  it('draws OneDrive and SharePoint as named monograms (no packaged logo)', () => {
    const { getByRole } = render(
      <>
        <BrandIcon brand="onedrive" />
        <BrandIcon brand="sharepoint" />
      </>,
    );
    expect(getByRole('img', { name: 'OneDrive' }).querySelector('text')?.textContent).toBe('O');
    expect(getByRole('img', { name: 'SharePoint' }).querySelector('text')?.textContent).toBe('S');
  });
  it('names MCP servers', () => {
    expect(brandLabel('mcp-playwright')).toBe('MCP playwright');
  });
});
