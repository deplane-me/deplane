import { cn } from './lib/utils.ts';
import { applyTheme, savedTheme } from './theme.ts';

describe('the theme', () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it('is Dark until changed', () => {
    expect(savedTheme()).toBe('dark');
  });

  it("is the browser's once chosen, on <html> for the tokens", () => {
    applyTheme('light', { save: true });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(savedTheme()).toBe('light');
    applyTheme('system', { save: true });
    expect(savedTheme()).toBe('system');
  });

  it('shows a theme without keeping it unless asked', () => {
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(savedTheme()).toBe('dark');
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem('deplane.theme', 'sepia');
    expect(savedTheme()).toBe('dark');
  });
});

describe('cn', () => {
  it("tells the Board's type sizes from its colours", () => {
    expect(cn('font-mono text-eyebrow text-dim', 'text-amber')).toBe(
      'font-mono text-eyebrow text-amber',
    );
    expect(cn('text-body', 'text-hero')).toBe('text-hero');
  });

  it("knows the Board's radii and spacing", () => {
    expect(cn('rounded-panel', 'rounded-row')).toBe('rounded-row');
    expect(cn('p-xxl', 'p-lg')).toBe('p-lg');
  });
});
