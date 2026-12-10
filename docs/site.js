/* taksal.dev — Interactive UI controls (theme, quick-install tabs, showcase, docs tabs, copy) */
(function () {
  const root = document.documentElement;
  const THEME_KEY = 'taksal_site_theme';

  // 1. Theme management (respects saved preference or OS preference)
  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  let currentTheme = savedTheme || (prefersLight ? 'light' : 'dark');

  function applyTheme(theme) {
    currentTheme = theme;
    root.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      btn.innerHTML =
        theme === 'dark'
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }
    updateShowcaseImage();
  }

  // 2. Quick-Install command switcher
  const INSTALL_COMMANDS = {
    start: 'git clone https://github.com/rbaljinder/taksal.git && cd taksal && npm install && npm start',
    app: 'git clone https://github.com/rbaljinder/taksal.git && cd taksal && npm install && npm run app',
    demo: 'git clone https://github.com/rbaljinder/taksal.git && cd taksal && npm install && node bin/taksal.mjs --demo',
  };

  let currentInstallMode = 'start';
  const installCmdText = document.getElementById('install-cmd-text');
  const installCopyBtn = document.getElementById('install-copy-btn');

  document.querySelectorAll('[data-install-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-install-tab');
      if (!mode || !INSTALL_COMMANDS[mode]) return;
      currentInstallMode = mode;
      document.querySelectorAll('[data-install-tab]').forEach((b) => {
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      if (installCmdText) installCmdText.textContent = INSTALL_COMMANDS[mode];
    });
  });

  if (installCopyBtn) {
    installCopyBtn.addEventListener('click', () => {
      copyText(INSTALL_COMMANDS[currentInstallMode], installCopyBtn);
    });
  }

  // 3. Interactive Product Showcase switcher
  const SHOWCASE_VIEWS = {
    workbench: {
      dark: 'media/workbench-dark.webp',
      light: 'media/workbench-light.webp',
      alt: 'Taksal Split Workbench showing Assistant thread, multi-repo file tree, and inline code diffs',
      caption: 'Assistant thread, multi-repo file tree, inline diff review, and approval bar in one local view.',
    },
    cluster: {
      dark: 'media/cluster-studio.webp',
      light: 'media/cluster-studio.webp',
      alt: 'Taksal Live Cluster Studio showing Isometric Forge and execution stream with overlap alerts',
      caption: 'Monitor parallel agents in real time with file-overlap alerts before branches collide.',
    },
    workflows: {
      dark: 'media/workflows-dag.webp',
      light: 'media/workflows-dag.webp',
      alt: 'Taksal Visual Multi-Agent Workflow DAG Builder and Scheduled Routines',
      caption: 'Author reusable .taksal/workflows/*.json DAGs visually and stream waves live or headlessly in CI.',
    },
    analytics: {
      dark: 'media/analytics-routing.webp',
      light: 'media/analytics-routing.webp',
      alt: 'Taksal Cost, Efficiency and Smart Routing Policy modal',
      caption: 'Track prompt-cache savings, model spend, and automatic budget step-down via .taksal/routing.json.',
    },
  };

  let currentShowcase = 'workbench';
  const showcaseImg = document.getElementById('showcase-img');
  const showcaseCaption = document.getElementById('showcase-caption');

  function updateShowcaseImage() {
    const view = SHOWCASE_VIEWS[currentShowcase];
    if (!view || !showcaseImg) return;
    const src = currentTheme === 'light' ? view.light : view.dark;
    if (showcaseImg.getAttribute('src') !== src) {
      showcaseImg.setAttribute('src', src);
    }
    showcaseImg.setAttribute('alt', view.alt);
    if (showcaseCaption) showcaseCaption.textContent = view.caption;
  }

  document.querySelectorAll('[data-showcase-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-showcase-tab');
      if (!key || !SHOWCASE_VIEWS[key]) return;
      currentShowcase = key;
      document.querySelectorAll('[data-showcase-tab]').forEach((b) => {
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      updateShowcaseImage();
    });
  });

  // 4. Single-page Docs tabs
  document.querySelectorAll('[data-docs-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-docs-tab');
      if (!target) return;
      document.querySelectorAll('[data-docs-tab]').forEach((b) => {
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      document.querySelectorAll('[data-docs-panel]').forEach((panel) => {
        if (panel.getAttribute('data-docs-panel') === target) {
          panel.removeAttribute('hidden');
        } else {
          panel.setAttribute('hidden', '');
        }
      });
    });
  });

  // 5. Generic copy buttons on code snippets
  function copyText(text, btn) {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      const prev = btn.textContent;
      btn.setAttribute('data-copied', 'true');
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.removeAttribute('data-copied');
        btn.textContent = prev;
      }, 1500);
    });
  }

  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-copy-target');
      const el = id ? document.getElementById(id) : null;
      if (el) copyText(el.textContent.trim(), btn);
    });
  });

  // 6. Theme toggle listener
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
    });
  }

  applyTheme(currentTheme);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
