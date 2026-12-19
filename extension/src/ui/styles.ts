export const BADGE_SHADOW_CSS = `
:host {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  font-family: 'Google Sans', Roboto, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  line-height: 1;
}

.gfs-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  border: 1px solid transparent;
  cursor: pointer;
  user-select: none;
  transition: transform 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease;
  white-space: nowrap;
}

.gfs-badge:hover,
.gfs-badge:focus-visible {
  transform: translateY(-0.5px);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.14);
  outline: none;
}

.gfs-badge--compact {
  padding: 2px 7px;
  font-size: 11px;
}

.gfs-badge--tight {
  padding: 0 5px;
  font-size: 9.5px;
  line-height: 12px;
  gap: 3px;
}

.gfs-badge--tight .gfs-sub {
  display: none;
}

.gfs-icon {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}

.gfs-badge--tight .gfs-icon {
  width: 9.5px;
  height: 9.5px;
}

.gfs-sub {
  font-weight: 500;
  opacity: 0.85;
  font-size: 10.5px;
}

/* Light theme palette */
.gfs-tier-confirmed {
  background: #e6f6ee;
  color: #0b6e44;
  border-color: #a7e3c6;
}
.gfs-tier-high {
  background: #e6f4fe;
  color: #075985;
  border-color: #9dd6fb;
}
.gfs-tier-moderate {
  background: #fef5e3;
  color: #92400e;
  border-color: #f9d48b;
}
.gfs-tier-low {
  background: #fff0e6;
  color: #9a3412;
  border-color: #f9c29f;
}
.gfs-tier-coming_soon {
  background: #eef2ff;
  color: #3730a3;
  border-color: #c7d2fe;
}
.gfs-tier-none {
  background: #f1f3f4;
  color: #5f6368;
  border-color: #dadce0;
  font-weight: 500;
}
.gfs-tier-unknown {
  background: transparent;
  color: #70757a;
  border-color: #dadce0;
  border-style: dashed;
  font-weight: 500;
}

/* Dark theme palette */
:host([data-theme="dark"]) .gfs-tier-confirmed {
  background: rgba(16, 185, 129, 0.16);
  color: #6ee7b7;
  border-color: rgba(52, 211, 153, 0.35);
}
:host([data-theme="dark"]) .gfs-tier-high {
  background: rgba(56, 189, 248, 0.16);
  color: #7dd3fc;
  border-color: rgba(56, 189, 248, 0.35);
}
:host([data-theme="dark"]) .gfs-tier-moderate {
  background: rgba(251, 191, 36, 0.15);
  color: #fcd34d;
  border-color: rgba(251, 191, 36, 0.35);
}
:host([data-theme="dark"]) .gfs-tier-low {
  background: rgba(251, 146, 60, 0.15);
  color: #fdba74;
  border-color: rgba(251, 146, 60, 0.35);
}
:host([data-theme="dark"]) .gfs-tier-coming_soon {
  background: rgba(129, 140, 248, 0.16);
  color: #c7d2fe;
  border-color: rgba(129, 140, 248, 0.35);
}
:host([data-theme="dark"]) .gfs-tier-none {
  background: rgba(255, 255, 255, 0.06);
  color: #9aa0a6;
  border-color: rgba(255, 255, 255, 0.14);
}
:host([data-theme="dark"]) .gfs-tier-unknown {
  background: transparent;
  color: #9aa0a6;
  border-color: rgba(255, 255, 255, 0.2);
}
`;

export const TOOLTIP_SHADOW_CSS = `
:host {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483647;
  pointer-events: none;
  font-family: 'Google Sans', Roboto, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

.gfs-tooltip {
  box-sizing: border-box;
  position: fixed;
  width: 340px;
  max-width: calc(100vw - 24px);
  background: #ffffff;
  color: #202124;
  border: 1px solid #dadce0;
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18), 0 2px 6px rgba(0, 0, 0, 0.08);
  padding: 12px 14px;
  pointer-events: none;
  visibility: hidden;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 0.14s ease, transform 0.14s ease, visibility 0.14s ease;
  font-size: 12.5px;
  line-height: 1.45;
}

.gfs-tooltip.is-visible {
  pointer-events: auto;
  visibility: visible;
  opacity: 1;
  transform: translateY(0);
}

:host([data-theme="dark"]) .gfs-tooltip {
  background: #202124;
  color: #e8eaed;
  border-color: #3c4043;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55);
}

.gfs-tt-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid #eceff1;
}
:host([data-theme="dark"]) .gfs-tt-header {
  border-bottom-color: #3c4043;
}

.gfs-tt-title {
  font-weight: 700;
  font-size: 13.5px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.gfs-tt-pct {
  font-weight: 700;
  font-size: 13px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f1f3f4;
  color: #202124;
}
:host([data-theme="dark"]) .gfs-tt-pct {
  background: #303134;
  color: #e8eaed;
}

.gfs-leg-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gfs-leg {
  background: #f8f9fa;
  border: 1px solid #e8eaed;
  border-radius: 8px;
  padding: 8px 10px;
}
:host([data-theme="dark"]) .gfs-leg {
  background: #292a2d;
  border-color: #3c4043;
}

.gfs-leg-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-weight: 600;
  margin-bottom: 3px;
}

.gfs-leg-carrier {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.gfs-chip {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: #e8f0fe;
  color: #1967d2;
}
:host([data-theme="dark"]) .gfs-chip {
  background: rgba(138, 180, 248, 0.16);
  color: #8ab4f8;
}

.gfs-leg-meta {
  font-size: 11.5px;
  color: #5f6368;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
:host([data-theme="dark"]) .gfs-leg-meta {
  color: #bdc1c6;
}

.gfs-leg-pricing {
  margin-top: 4px;
  font-size: 11px;
  font-weight: 500;
  color: #137333;
}
:host([data-theme="dark"]) .gfs-leg-pricing {
  color: #81c995;
}

.gfs-leg-pricing--paid {
  color: #b06000;
}
:host([data-theme="dark"]) .gfs-leg-pricing--paid {
  color: #fdd663;
}

.gfs-live-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: #1a73e8;
  text-decoration: none;
}
.gfs-live-link:hover {
  text-decoration: underline;
}
:host([data-theme="dark"]) .gfs-live-link {
  color: #8ab4f8;
}

.gfs-tt-footer {
  margin-top: 9px;
  padding-top: 7px;
  border-top: 1px solid #eceff1;
  font-size: 10.5px;
  color: #70757a;
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
:host([data-theme="dark"]) .gfs-tt-footer {
  border-top-color: #3c4043;
  color: #9aa0a6;
}
`;

export const FILTER_BAR_SHADOW_CSS = `
:host {
  position: fixed;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 30;
  max-width: calc(100vw - 24px);
  font-family: 'Google Sans', Roboto, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

.gfs-bar {
  box-sizing: border-box;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  max-width: 100%;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(10px);
  border: 1px solid #dadce0;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08);
  color: #202124;
  font-size: 12.5px;
  white-space: nowrap;
}

:host([data-theme="dark"]) .gfs-bar {
  background: rgba(32, 33, 36, 0.96);
  border-color: #3c4043;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.55);
  color: #e8eaed;
}

.gfs-bar-left {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
}

.gfs-brand {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 700;
  margin-right: 4px;
  color: #0b6e44;
}
:host([data-theme="dark"]) .gfs-brand {
  color: #6ee7b7;
}

.gfs-pill-btn {
  appearance: none;
  border: 1px solid #dadce0;
  background: #ffffff;
  color: #3c4043;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.gfs-pill-btn:hover {
  background: #f1f3f4;
}
.gfs-pill-btn.is-active {
  background: #e6f6ee;
  border-color: #0d7a4f;
  color: #0b6e44;
  font-weight: 600;
}

:host([data-theme="dark"]) .gfs-pill-btn {
  background: #202124;
  border-color: #5f6368;
  color: #e8eaed;
}
:host([data-theme="dark"]) .gfs-pill-btn:hover {
  background: #303134;
}
:host([data-theme="dark"]) .gfs-pill-btn.is-active {
  background: rgba(16, 185, 129, 0.2);
  border-color: #34d399;
  color: #6ee7b7;
}

.gfs-bar-right {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: #5f6368;
}
:host([data-theme="dark"]) .gfs-bar-right {
  color: #bdc1c6;
}

.gfs-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  user-select: none;
}

.gfs-toggle input {
  accent-color: #0d7a4f;
  cursor: pointer;
}

@media (max-width: 900px) {
  :host {
    bottom: 10px;
    width: calc(100vw - 16px);
    max-width: calc(100vw - 16px);
  }

  .gfs-bar {
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 10px;
    padding: 8px 12px;
    border-radius: 16px;
    white-space: normal;
  }

  .gfs-bar-left,
  .gfs-bar-right {
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 8px;
  }

  .gfs-pill-btn {
    padding: 3px 8px;
    font-size: 11.5px;
  }
}
`;
