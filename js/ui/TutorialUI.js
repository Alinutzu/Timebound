/**
 * TutorialUI - Draws the tutorial tooltip from TutorialSystem events
 */

import eventBus from '../utils/EventBus.js';

class TutorialUI {
  constructor() {
    this.tooltip = null;
    this.target = null;
    this.position = 'center';
    this.buttons = [];
    this.retryTimer = null;
    this.trackTimer = null;

    this.bindStaticButtons();
    this.subscribe();
  }

  subscribe() {
    eventBus.on('tutorial:show-tooltip', (tooltip) => this.show(tooltip));
    eventBus.on('tutorial:hide-tooltip', () => this.hide());
  }

  bindStaticButtons() {
    const nextBtn = document.getElementById('tutorial-next');
    const skipBtn = document.getElementById('tutorial-skip');

    nextBtn?.addEventListener('click', () => {
      const primary = this.buttons.find((b) => !b.secondary);
      primary?.action();
    });

    skipBtn?.addEventListener('click', () => {
      const secondary = this.buttons.find((b) => b.secondary);
      secondary?.action();
    });
  }

  /**
   * Show one tutorial step
   */
  show(tooltip) {
    const el = document.getElementById('tutorial-tooltip');
    if (!el) return;

    this.tooltip = el;
    this.target = tooltip.target || null;
    this.position = tooltip.position || 'center';
    this.buttons = tooltip.buttons || [];

    document.getElementById('tutorial-title').textContent = tooltip.title || '';
    document.getElementById('tutorial-message').textContent = tooltip.message || '';

    // The Next button only shows when the step does not wait for a game event
    const nextBtn = document.getElementById('tutorial-next');
    if (nextBtn) {
      const hasPrimary = this.buttons.some((b) => !b.secondary);
      nextBtn.style.display = hasPrimary ? '' : 'none';
    }

    const skipBtn = document.getElementById('tutorial-skip');
    if (skipBtn) {
      const hasSecondary = this.buttons.some((b) => b.secondary);
      skipBtn.style.display = hasSecondary ? '' : 'none';
    }

    el.className = `tutorial-tooltip position-${this.position}`;
    el.style.display = 'block';

    this.place();
    this.startTracking();
  }

  /**
   * Hide the tooltip
   */
  hide() {
    this.stopTracking();

    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const el = this.tooltip || document.getElementById('tutorial-tooltip');
    if (el) {
      el.style.display = 'none';
      el.style.left = '';
      el.style.top = '';
    }

    this.target = null;
    this.buttons = [];
  }

  /**
   * Put the tooltip near its target, or in the middle of the screen
   */
  place(attempt = 0) {
    const el = this.tooltip;
    if (!el || el.style.display === 'none') return;

    if (this.position === 'center' || !this.target) {
      el.style.left = '';
      el.style.top = '';
      return;
    }

    const targetEl = document.querySelector(this.target);

    if (!targetEl) {
      // The target may render a moment later (for example a closed tab)
      if (attempt < 10) {
        this.retryTimer = setTimeout(() => this.place(attempt + 1), 100);
      } else {
        el.style.left = '';
        el.style.top = '';
      }
      return;
    }

    const rect = targetEl.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const gap = 16;
    const margin = 8;

    let left = rect.left + rect.width / 2 - box.width / 2;
    let top = rect.bottom + gap;

    if (this.position === 'top') {
      top = rect.top - box.height - gap;
    } else if (this.position === 'right') {
      left = rect.right + gap;
      top = rect.top + rect.height / 2 - box.height / 2;
    } else if (this.position === 'left') {
      left = rect.left - box.width - gap;
      top = rect.top + rect.height / 2 - box.height / 2;
    }

    const maxLeft = Math.max(margin, window.innerWidth - box.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - box.height - margin);

    el.style.left = `${Math.min(Math.max(left, margin), maxLeft)}px`;
    el.style.top = `${Math.min(Math.max(top, margin), maxTop)}px`;
  }

  /**
   * Follow the target when the page scrolls or resizes
   */
  startTracking() {
    this.stopTracking();

    const update = () => this.place();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);

    this.trackTimer = setInterval(update, 200);
    this.trackCleanup = () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }

  stopTracking() {
    if (this.trackTimer) {
      clearInterval(this.trackTimer);
      this.trackTimer = null;
    }
    if (this.trackCleanup) {
      this.trackCleanup();
      this.trackCleanup = null;
    }
  }
}

export default TutorialUI;
