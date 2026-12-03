/* Shared helpers for the 咖啡年会 lucky draw. */
(function () {
  'use strict';

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  async function api(path, options = {}) {
    const config = {
      method: options.method || 'GET',
      headers: { Accept: 'application/json', ...(options.headers || {}) },
      ...options,
    };
    if (options.body && typeof options.body !== 'string') {
      config.body = JSON.stringify(options.body);
      config.headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(path, config);
    let data = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json().catch(() => null);
    }
    if (!response.ok) {
      const error = new Error((data && data.error) || `请求失败（${response.status}）`);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function formatDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '时间待定';
    return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${WEEKDAYS[date.getDay()]} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatDateLong(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '时间待定';
    return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 · ${WEEKDAYS[date.getDay()]} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatDateShort(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '待定';
    return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} / ${WEEKDAYS[date.getDay()]}`;
  }

  function formatTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatClock(date = new Date()) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function formatNumber(value) {
    return new Intl.NumberFormat('zh-CN').format(Number(value) || 0);
  }

  function toDateTimeLocal(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function initials(name) {
    const clean = String(name || '').trim();
    if (!clean) return '客';
    if (/[\u4e00-\u9fff]/.test(clean)) return clean.slice(-1);
    return clean.slice(0, 2).toUpperCase();
  }

  function statusMeta(status) {
    const map = {
      checkin: { label: '签到进行中', className: 'pill-live' },
      live: { label: '抽奖进行中', className: 'pill-live' },
      ended: { label: '活动已结束', className: 'pill-muted' },
      draft: { label: '草稿', className: 'pill-muted' },
    };
    return map[status] || { label: '筹备中', className: 'pill-muted' };
  }

  function qrSrc(data, size = 480) {
    return `/api/qr?data=${encodeURIComponent(data)}&size=${encodeURIComponent(size)}`;
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }

  function debounce(fn, delay = 200) {
    let timer = null;
    return function debounced(...args) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fn.apply(this, args), delay);
    };
  }

  function toast(message, type = '') {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const node = document.createElement('div');
    node.className = `toast ${type ? `is-${type}` : ''}`.trim();
    node.textContent = message;
    stack.appendChild(node);
    window.setTimeout(() => {
      node.classList.add('is-leaving');
      window.setTimeout(() => node.remove(), 280);
    }, 3300);
  }

  function setButtonLoading(button, loading, loadingText = '处理中…') {
    if (!button) return;
    if (loading) {
      if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
    } else {
      button.disabled = false;
      if (button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
        delete button.dataset.originalHtml;
      }
    }
  }

  function confetti(options = {}) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const count = options.count || 150;
    const colors = options.colors || ['#d9ab70', '#f4e4c7', '#b96b42', '#8aa084', '#fffaf2', '#9a6e3a'];
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '9999',
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const width = window.innerWidth;
    const height = window.innerHeight;
    const originX = options.x ?? width / 2;
    const originY = options.y ?? height * 0.38;
    const spread = options.spread || 1;
    const duration = options.duration || 4600;
    const particles = Array.from({ length: count }, () => {
      const angle = (Math.random() * Math.PI * 2);
      const velocity = (Math.random() * 11 + 5) * spread;
      return {
        x: originX + (Math.random() - 0.5) * 120,
        y: originY + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * velocity * (0.6 + Math.random() * 0.7),
        vy: Math.sin(angle) * velocity - Math.random() * 6,
        gravity: 0.18 + Math.random() * 0.12,
        drag: 0.985,
        size: 5 + Math.random() * 8,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.24,
        wobble: Math.random() * Math.PI * 2,
        shape: Math.random() > 0.72 ? 'circle' : 'rect',
        life: 1,
      };
    });

    const start = performance.now();
    function frame(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, width, height);
      for (const particle of particles) {
        particle.vx *= particle.drag;
        particle.vy = particle.vy * particle.drag + particle.gravity;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.rotation += particle.spin;
        particle.wobble += 0.08;
        particle.life = Math.max(0, 1 - Math.max(0, elapsed - (duration - 900)) / 900);
        ctx.save();
        ctx.globalAlpha = particle.life;
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rotation);
        ctx.fillStyle = particle.color;
        if (particle.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, particle.size / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size * (0.4 + Math.abs(Math.sin(particle.wobble)) * 0.5));
        }
        ctx.restore();
      }
      if (elapsed < duration) {
        requestAnimationFrame(frame);
      } else {
        canvas.remove();
      }
    }
    requestAnimationFrame(frame);
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  window.GALA = {
    api,
    escapeHtml,
    formatDate,
    formatDateLong,
    formatDateShort,
    formatTime,
    formatClock,
    formatNumber,
    toDateTimeLocal,
    initials,
    statusMeta,
    qrSrc,
    copyText,
    debounce,
    toast,
    setButtonLoading,
    confetti,
    prefersReducedMotion,
  };
})();