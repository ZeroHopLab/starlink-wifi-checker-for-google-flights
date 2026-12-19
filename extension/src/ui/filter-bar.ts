import type { ExtensionSettings, FilterMode } from '../../../shared/schema.js';
import { FILTER_BAR_SHADOW_CSS } from './styles.js';

interface FilterOption {
  mode: FilterMode;
  label: string;
}

const FILTER_OPTIONS: FilterOption[] = [
  { mode: 'all', label: 'All flights' },
  { mode: 'guaranteed', label: 'Starlink 100%' },
  { mode: 'likely', label: 'Likely (≥50%)' },
  { mode: 'any', label: 'Any (>0%)' },
];

export class StarlinkFilterBar {
  readonly host: HTMLDivElement;
  private shadow: ShadowRoot;
  private countEl: HTMLSpanElement;
  private resetBtn: HTMLButtonElement;
  private buttons = new Map<FilterMode, HTMLButtonElement>();
  private hideZeroCheckbox: HTMLInputElement;
  private currentSettings: ExtensionSettings;

  constructor(
    initialSettings: ExtensionSettings,
    private onChange: (next: ExtensionSettings) => void,
    doc: Document = document,
  ) {
    this.currentSettings = { ...initialSettings };

    this.host = doc.createElement('div');
    this.host.setAttribute('data-gf-starlink-filterbar', 'true');
    this.shadow = this.host.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = FILTER_BAR_SHADOW_CSS;

    const bar = doc.createElement('div');
    bar.className = 'gfs-bar';

    const left = doc.createElement('div');
    left.className = 'gfs-bar-left';

    const brand = doc.createElement('span');
    brand.className = 'gfs-brand';
    brand.textContent = 'Starlink Filter';
    left.appendChild(brand);

    for (const opt of FILTER_OPTIONS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gfs-pill-btn';
      btn.textContent = opt.label;
      if (opt.mode === this.currentSettings.filterMode) {
        btn.classList.add('is-active');
      }
      btn.addEventListener('click', () => {
        this.currentSettings = { ...this.currentSettings, filterMode: opt.mode };
        this.syncState(this.currentSettings);
        this.onChange({ ...this.currentSettings });
      });
      this.buttons.set(opt.mode, btn);
      left.appendChild(btn);
    }

    const right = doc.createElement('div');
    right.className = 'gfs-bar-right';

    this.countEl = doc.createElement('span');
    this.countEl.textContent = '';

    this.resetBtn = doc.createElement('button');
    this.resetBtn.type = 'button';
    this.resetBtn.className = 'gfs-pill-btn';
    this.resetBtn.textContent = 'Reset';
    this.resetBtn.style.display = 'none';
    this.resetBtn.addEventListener('click', () => {
      this.currentSettings = { ...this.currentSettings, filterMode: 'all' };
      this.syncState(this.currentSettings);
      this.onChange({ ...this.currentSettings });
    });

    const toggleLabel = doc.createElement('label');
    toggleLabel.className = 'gfs-toggle';

    this.hideZeroCheckbox = doc.createElement('input');
    this.hideZeroCheckbox.type = 'checkbox';
    this.hideZeroCheckbox.checked = this.currentSettings.hideZeroPercentBadges;
    this.hideZeroCheckbox.addEventListener('change', () => {
      this.currentSettings = {
        ...this.currentSettings,
        hideZeroPercentBadges: this.hideZeroCheckbox.checked,
      };
      this.onChange({ ...this.currentSettings });
    });

    const toggleText = doc.createElement('span');
    toggleText.textContent = 'Hide 0% badges';

    toggleLabel.append(this.hideZeroCheckbox, toggleText);
    right.append(this.countEl, this.resetBtn, toggleLabel);
    bar.append(left, right);
    this.shadow.append(style, bar);
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.host.setAttribute('data-theme', theme);
  }

  syncState(settings: ExtensionSettings): void {
    this.currentSettings = { ...settings };
    for (const [mode, btn] of this.buttons.entries()) {
      btn.classList.toggle('is-active', mode === settings.filterMode);
    }
    this.hideZeroCheckbox.checked = settings.hideZeroPercentBadges;
  }

  updateCounts(visibleCount: number, totalCount: number): void {
    if (totalCount === 0) {
      this.countEl.textContent = '';
      this.resetBtn.style.display = 'none';
      return;
    }
    this.countEl.textContent =
      visibleCount === totalCount
        ? `${totalCount} flights checked`
        : `Showing ${visibleCount} of ${totalCount}`;
    this.resetBtn.style.display = visibleCount === 0 ? 'inline-block' : 'none';
  }
}
