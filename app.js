// ArcadeShelf — Unblocked Browser Games Portal
// Loads game iframe definitions from /games.json and manages playback, search, filters, and local shelf additions.

const STORAGE_FAVS = 'arcadeshelf_favorites';
const STORAGE_RECENT = 'arcadeshelf_recent';
const STORAGE_CUSTOM = 'arcadeshelf_custom_games';

/**
 * @typedef {Object} GameEntry
 * @property {string} id
 * @property {string} title
 * @property {string} category
 * @property {string} controls
 * @property {string} description
 * @property {string | null} thumbnail
 * @property {string} accent
 * @property {string} iframe
 * @property {boolean} [isCustom]
 */

/** @type {GameEntry[]} */
let baseGames = [];
/** @type {GameEntry[]} */
let allGames = [];
/** @type {string[]} */
let favorites = readJsonStorage(STORAGE_FAVS, []);
/** @type {string[]} */
let recentIds = readJsonStorage(STORAGE_RECENT, []);
let activeCategory = 'All';
let searchQuery = '';
/** @type {GameEntry | null} */
let activeGame = null;

// DOM References
const gamesGrid = document.getElementById('gamesGrid');
const catalogStatus = document.getElementById('catalogStatus');
const countReadout = document.getElementById('countReadout');
const searchInput = document.getElementById('searchInput');
const filterTabs = document.querySelectorAll('.tab-btn');

const playerSection = document.getElementById('playerSection');
const heroSection = document.getElementById('heroSection');
const playerTitle = document.getElementById('playerTitle');
const playerSubtitle = document.getElementById('playerSubtitle');
const playerDesc = document.getElementById('playerDesc');
const playerIframeCode = document.getElementById('playerIframeCode');
const iframeStage = document.getElementById('iframeStage');
const playerFavBtn = document.getElementById('playerFavBtn');
const playerDownloadBtn = document.getElementById('playerDownloadBtn');
const playerReloadBtn = document.getElementById('playerReloadBtn');
const playerFullscreenBtn = document.getElementById('playerFullscreenBtn');
const playerCloseBtn = document.getElementById('playerCloseBtn');

const recentSection = document.getElementById('recentSection');
const recentStrip = document.getElementById('recentStrip');
const clearRecentBtn = document.getElementById('clearRecentBtn');

const playFeaturedBtn = document.getElementById('playFeaturedBtn');
const randomGameBtn = document.getElementById('randomGameBtn');

const addGameModal = document.getElementById('addGameModal');
const openAddGameBtn = document.getElementById('openAddGameBtn');
const footerAddBtn = document.getElementById('footerAddBtn');
const closeAddModalBtn = document.getElementById('closeAddModalBtn');
const cancelAddModalBtn = document.getElementById('cancelAddModalBtn');
const addGameForm = document.getElementById('addGameForm');
const addFormError = document.getElementById('addFormError');

const jsonModal = document.getElementById('jsonModal');
const openJsonBtn = document.getElementById('openJsonBtn');
const footerJsonBtn = document.getElementById('footerJsonBtn');
const closeJsonModalBtn = document.getElementById('closeJsonModalBtn');
const copyJsonBtn = document.getElementById('copyJsonBtn');
const jsonPreview = document.getElementById('jsonPreview');

/**
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Safely parses an iframe HTML string from games.json and builds a clean iframe element.
 * Allows only relative paths (starting with '/') or http(s) URLs.
 * @param {string} iframeMarkup
 * @param {string} fallbackTitle
 * @returns {HTMLIFrameElement | null}
 */
function buildIframeFromJson(iframeMarkup, fallbackTitle) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(iframeMarkup, 'text/html');
  const parsed = doc.querySelector('iframe');
  if (!parsed) return null;

  const rawSrc = (parsed.getAttribute('src') || '').trim();
  if (!isSafeIframeUrl(rawSrc)) return null;

  const el = document.createElement('iframe');
  el.src = rawSrc;
  el.title = parsed.getAttribute('title') || fallbackTitle;
  el.setAttribute('allowfullscreen', '');
  el.setAttribute('allow', 'fullscreen; autoplay');
  el.setAttribute('referrerpolicy', 'no-referrer');
  return el;
}

/**
 * Validates that an iframe URL uses http:, https:, or a relative root path.
 * @param {string} url
 * @returns {boolean}
 */
function isSafeIframeUrl(url) {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Extracts a validated iframe src URL from the game's iframe HTML string.
 * @param {string} iframeMarkup
 * @returns {string | null}
 */
function extractIframeSrc(iframeMarkup) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(iframeMarkup, 'text/html');
  const parsed = doc.querySelector('iframe');
  if (!parsed) return null;
  const rawSrc = (parsed.getAttribute('src') || '').trim();
  return isSafeIframeUrl(rawSrc) ? rawSrc : null;
}

/**
 * Escapes HTML special characters for safe interpolation inside generated HTML wrappers.
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a standalone HTML wrapper fallback when a game points to a cross-origin URL.
 * @param {GameEntry} game
 * @param {string} srcUrl
 * @returns {string}
 */
function buildStandaloneWrapperHtml(game, srcUrl) {
  const safeTitle = escapeHtml(game.title);
  const safeSrc = escapeHtml(srcUrl);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0e1117; }
    iframe { width: 100%; height: 100%; border: 0; display: block; }
  </style>
</head>
<body>
  <iframe src="${safeSrc}" title="${safeTitle}" allowfullscreen allow="fullscreen; autoplay" referrerpolicy="no-referrer"></iframe>
</body>
</html>
`;
}

/**
 * Downloads the game as a standalone .html file.
 * Fetches the full HTML source for local/CORS-enabled games, or falls back to a clean full-viewport iframe wrapper.
 * @param {GameEntry} game
 * @param {HTMLButtonElement} [triggerBtn]
 * @param {string} [idleLabel]
 * @param {string} [doneLabel]
 */
async function downloadGameHtml(game, triggerBtn, idleLabel = 'Download HTML', doneLabel = 'Downloaded') {
  const srcUrl = extractIframeSrc(game.iframe);
  if (!srcUrl) return;

  if (triggerBtn) triggerBtn.disabled = true;

  let htmlContent = '';
  try {
    const resolved = new URL(srcUrl, window.location.origin);
    if (resolved.origin === window.location.origin) {
      const res = await fetch(resolved.href);
      if (res.ok) {
        htmlContent = await res.text();
      }
    }
  } catch {
    // Fall back to standalone iframe wrapper below
  }

  if (!htmlContent) {
    htmlContent = buildStandaloneWrapperHtml(game, srcUrl);
  }

  const slug = game.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'game';

  const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${slug}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  if (triggerBtn) {
    triggerBtn.disabled = false;
    triggerBtn.textContent = doneLabel;
    setTimeout(() => {
      triggerBtn.textContent = idleLabel;
    }, 1400);
  }
}

/**
 * Generates crisp inline SVG cover artwork for games without raster thumbnails
 * or as a zero-broken-image fallback.
 * @param {GameEntry} game
 * @returns {string}
 */
function createSvgCover(game) {
  const accent = game.accent || '#f59e0b';
  if (game.id === 'mine-grid') {
    return `
      <svg viewBox="0 0 240 180" width="100%" height="100%" aria-hidden="true">
        <rect width="240" height="180" fill="#131922"/>
        <g transform="translate(52,22)">
          <rect x="0" y="0" width="40" height="40" rx="6" fill="#1e2736" stroke="rgba(255,255,255,0.08)"/>
          <rect x="48" y="0" width="40" height="40" rx="6" fill="#18202c" stroke="rgba(255,255,255,0.06)"/>
          <rect x="96" y="0" width="40" height="40" rx="6" fill="#1e2736" stroke="rgba(255,255,255,0.08)"/>
          <rect x="0" y="48" width="40" height="40" rx="6" fill="#18202c" stroke="rgba(255,255,255,0.06)"/>
          <rect x="48" y="48" width="40" height="40" rx="6" fill="#232d3f" stroke="${accent}" stroke-opacity="0.55"/>
          <rect x="96" y="48" width="40" height="40" rx="6" fill="#18202c" stroke="rgba(255,255,255,0.06)"/>
          <rect x="0" y="96" width="40" height="40" rx="6" fill="#1e2736" stroke="rgba(255,255,255,0.08)"/>
          <rect x="48" y="96" width="40" height="40" rx="6" fill="#18202c" stroke="rgba(255,255,255,0.06)"/>
          <rect x="96" y="96" width="40" height="40" rx="6" fill="#1e2736" stroke="rgba(255,255,255,0.08)"/>
          <text x="20" y="26" text-anchor="middle" fill="${accent}" font-size="18" font-weight="700" font-family="sans-serif">1</text>
          <text x="68" y="74" text-anchor="middle" fill="#f59e0b" font-size="18" font-weight="700" font-family="sans-serif">F</text>
          <text x="116" y="74" text-anchor="middle" fill="#34d399" font-size="18" font-weight="700" font-family="sans-serif">2</text>
          <text x="68" y="122" text-anchor="middle" fill="${accent}" font-size="18" font-weight="700" font-family="sans-serif">1</text>
        </g>
      </svg>`;
  }

  if (game.id === 'signal-match') {
    return `
      <svg viewBox="0 0 240 180" width="100%" height="100%" aria-hidden="true">
        <rect width="240" height="180" fill="#131922"/>
        <g transform="translate(46,24)">
          <rect x="0" y="0" width="64" height="58" rx="8" fill="#1f2837" stroke="rgba(255,255,255,0.1)"/>
          <rect x="82" y="0" width="64" height="58" rx="8" fill="#0f3a2e" stroke="#10b981" stroke-opacity="0.5"/>
          <rect x="0" y="74" width="64" height="58" rx="8" fill="#0f3a2e" stroke="#10b981" stroke-opacity="0.5"/>
          <rect x="82" y="74" width="64" height="58" rx="8" fill="#1f2837" stroke="rgba(255,255,255,0.1)"/>
          <polygon points="114,16 128,42 100,42" fill="#34d399"/>
          <polygon points="32,90 46,116 18,116" fill="#34d399"/>
          <circle cx="32" cy="29" r="9" fill="#475569"/>
          <rect x="105" y="94" width="18" height="18" rx="3" fill="#475569"/>
        </g>
      </svg>`;
  }

  if (game.id === 'table-rally') {
    return `
      <svg viewBox="0 0 240 180" width="100%" height="100%" aria-hidden="true">
        <rect width="240" height="180" fill="#0e3826"/>
        <line x1="120" y1="14" x2="120" y2="166" stroke="rgba(255,255,255,0.22)" stroke-width="2" stroke-dasharray="6 6"/>
        <rect x="26" y="46" width="10" height="52" rx="4" fill="#f8fafc"/>
        <rect x="204" y="78" width="10" height="52" rx="4" fill="#f8fafc"/>
        <circle cx="144" cy="74" r="8" fill="#f59e0b"/>
      </svg>`;
  }

  return `
    <svg viewBox="0 0 240 180" width="100%" height="100%" aria-hidden="true">
      <rect width="240" height="180" fill="#141b25"/>
      <rect x="70" y="54" width="100" height="72" rx="12" fill="#1e2736" stroke="${accent}" stroke-opacity="0.6" stroke-width="2"/>
      <polygon points="112,76 112,104 136,90" fill="${accent}"/>
    </svg>`;
}

async function loadCatalog() {
  showStatus('Loading games from games.json...');
  try {
    const res = await fetch('/games.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Invalid games.json format');
    baseGames = data;
    mergeCatalog();
    renderAll();
  } catch (err) {
    showStatus(`Could not load /games.json (${err instanceof Error ? err.message : 'Unknown error'}).`);
  }
}

function mergeCatalog() {
  const custom = readJsonStorage(STORAGE_CUSTOM, []);
  allGames = [...baseGames, ...(Array.isArray(custom) ? custom : [])];
}

function showStatus(msg) {
  catalogStatus.textContent = msg;
  catalogStatus.classList.remove('hidden');
}

function hideStatus() {
  catalogStatus.classList.add('hidden');
}

function getFilteredGames() {
  const q = searchQuery.trim().toLowerCase();
  return allGames.filter(game => {
    if (activeCategory === 'Favorites' && !favorites.includes(game.id)) {
      return false;
    }
    if (activeCategory !== 'All' && activeCategory !== 'Favorites' && game.category !== activeCategory) {
      return false;
    }
    if (!q) return true;
    return (
      game.title.toLowerCase().includes(q) ||
      game.category.toLowerCase().includes(q) ||
      game.controls.toLowerCase().includes(q) ||
      game.description.toLowerCase().includes(q)
    );
  });
}

function renderAll() {
  renderCatalog();
  renderRecentStrip();
  updatePlayerFavoriteButton();
}

function renderCatalog() {
  const filtered = getFilteredGames();
  countReadout.textContent = `${filtered.length} ${filtered.length === 1 ? 'game' : 'games'}`;
  gamesGrid.innerHTML = '';

  if (filtered.length === 0) {
    showStatus(
      activeCategory === 'Favorites'
        ? 'No favorite games yet. Click the star button on any game card to save it here.'
        : 'No games match your current search or category filter.'
    );
    return;
  }

  hideStatus();

  filtered.forEach(game => {
    const card = document.createElement('article');
    card.className = 'game-card';

    const media = document.createElement('div');
    media.className = 'card-media';
    media.tabIndex = 0;
    media.setAttribute('role', 'button');
    media.setAttribute('aria-label', `Play ${game.title}`);

    if (game.thumbnail) {
      const img = document.createElement('img');
      img.src = game.thumbnail;
      img.alt = `${game.title} cover art`;
      img.setAttribute('referrerpolicy', 'no-referrer');
      img.addEventListener('error', () => {
        media.innerHTML = `<div class="card-svg-cover">${createSvgCover(game)}</div>`;
      });
      media.appendChild(img);
    } else {
      media.innerHTML = `<div class="card-svg-cover">${createSvgCover(game)}</div>`;
    }

    media.addEventListener('click', () => launchGame(game));
    media.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        launchGame(game);
      }
    });

    const body = document.createElement('div');
    body.className = 'card-body';

    const meta = document.createElement('div');
    meta.className = 'card-meta-line';
    meta.textContent = `${game.category} · ${game.controls}`;

    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = game.title;

    const desc = document.createElement('p');
    desc.className = 'card-desc';
    desc.textContent = game.description;

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'btn btn-primary btn-play';
    playBtn.textContent = 'Play';
    playBtn.addEventListener('click', () => launchGame(game));

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    const isFav = favorites.includes(game.id);
    favBtn.className = `fav-icon-btn${isFav ? ' is-favorite' : ''}`;
    favBtn.setAttribute('aria-label', isFav ? `Remove ${game.title} from favorites` : `Add ${game.title} to favorites`);
    favBtn.setAttribute('aria-pressed', String(isFav));
    favBtn.textContent = isFav ? '★' : '☆';
    favBtn.addEventListener('click', () => toggleFavorite(game.id));

    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'fav-icon-btn';
    dlBtn.title = `Download ${game.title} as HTML`;
    dlBtn.setAttribute('aria-label', `Download ${game.title} as HTML`);
    dlBtn.textContent = '↓';
    dlBtn.addEventListener('click', () => downloadGameHtml(game, dlBtn, '↓', '✓'));

    actions.appendChild(playBtn);
    actions.appendChild(dlBtn);
    actions.appendChild(favBtn);

    if (game.isCustom) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'fav-icon-btn';
      delBtn.setAttribute('aria-label', `Remove custom game ${game.title}`);
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => removeCustomGame(game.id));
      actions.appendChild(delBtn);
    }

    body.appendChild(meta);
    body.appendChild(title);
    body.appendChild(desc);
    body.appendChild(actions);

    card.appendChild(media);
    card.appendChild(body);
    gamesGrid.appendChild(card);
  });
}

function renderRecentStrip() {
  const recentGames = recentIds
    .map(id => allGames.find(g => g.id === id))
    .filter(/** @returns {g is GameEntry} */ g => Boolean(g));

  if (recentGames.length === 0) {
    recentSection.classList.add('hidden');
    return;
  }

  recentSection.classList.remove('hidden');
  recentStrip.innerHTML = '';

  recentGames.slice(0, 4).forEach(game => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-item';
    btn.addEventListener('click', () => launchGame(game));

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'recent-item-title';
    title.textContent = game.title;
    const meta = document.createElement('div');
    meta.className = 'recent-item-meta';
    meta.textContent = `${game.category} · ${game.controls}`;
    info.appendChild(title);
    info.appendChild(meta);

    const cue = document.createElement('span');
    cue.className = 'recent-play-cue';
    cue.textContent = 'Resume';

    btn.appendChild(info);
    btn.appendChild(cue);
    recentStrip.appendChild(btn);
  });
}

/**
 * Launches a game inside the iframe stage using the iframe entry from games.json.
 * @param {GameEntry} game
 */
function launchGame(game) {
  const iframeEl = buildIframeFromJson(game.iframe, game.title);
  if (!iframeEl) return;

  activeGame = game;
  playerTitle.textContent = game.title;
  playerSubtitle.textContent = `${game.category} · ${game.controls}`;
  playerDesc.textContent = game.description;
  playerIframeCode.textContent = game.iframe;

  iframeStage.innerHTML = '';
  iframeStage.appendChild(iframeEl);

  heroSection.classList.add('hidden');
  playerSection.classList.remove('hidden');

  recentIds = [game.id, ...recentIds.filter(id => id !== game.id)].slice(0, 6);
  localStorage.setItem(STORAGE_RECENT, JSON.stringify(recentIds));
  renderRecentStrip();
  updatePlayerFavoriteButton();

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closePlayer() {
  activeGame = null;
  iframeStage.innerHTML = '';
  playerSection.classList.add('hidden');
  heroSection.classList.remove('hidden');
}

function toggleFavorite(gameId) {
  if (favorites.includes(gameId)) {
    favorites = favorites.filter(id => id !== gameId);
  } else {
    favorites = [...favorites, gameId];
  }
  localStorage.setItem(STORAGE_FAVS, JSON.stringify(favorites));
  renderCatalog();
  updatePlayerFavoriteButton();
}

function updatePlayerFavoriteButton() {
  if (!activeGame) return;
  const isFav = favorites.includes(activeGame.id);
  playerFavBtn.textContent = isFav ? 'Favorited' : 'Favorite';
  playerFavBtn.classList.toggle('is-active', isFav);
}

/**
 * Removes a user-added custom game from localStorage.
 * @param {string} gameId
 */
function removeCustomGame(gameId) {
  const custom = readJsonStorage(STORAGE_CUSTOM, []);
  const next = Array.isArray(custom) ? custom.filter(g => g.id !== gameId) : [];
  localStorage.setItem(STORAGE_CUSTOM, JSON.stringify(next));
  if (activeGame && activeGame.id === gameId) closePlayer();
  mergeCatalog();
  renderAll();
}

// Filter & Search Events
filterTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const cat = tab.getAttribute('data-category') || 'All';
    setActiveCategory(cat);
  });
});

function setActiveCategory(cat) {
  activeCategory = cat;
  filterTabs.forEach(t => {
    const isMatch = t.getAttribute('data-category') === cat;
    t.classList.toggle('active', isMatch);
    t.setAttribute('aria-selected', String(isMatch));
  });
  renderCatalog();
}

searchInput.addEventListener('input', e => {
  const target = /** @type {HTMLInputElement} */ (e.target);
  searchQuery = target.value;
  renderCatalog();
});

// Top Navigation Shortcuts
document.querySelectorAll('.nav-link[data-nav]').forEach(link => {
  link.addEventListener('click', () => {
    const nav = link.getAttribute('data-nav');
    if (nav === 'favorites') {
      setActiveCategory('Favorites');
    } else if (nav === 'catalog') {
      setActiveCategory('All');
    }
  });
});

// Player Controls
playerFavBtn.addEventListener('click', () => {
  if (activeGame) toggleFavorite(activeGame.id);
});

playerDownloadBtn.addEventListener('click', () => {
  if (activeGame) downloadGameHtml(activeGame, playerDownloadBtn, 'Download HTML', 'Downloaded');
});

playerReloadBtn.addEventListener('click', () => {
  if (!activeGame) return;
  const iframeEl = buildIframeFromJson(activeGame.iframe, activeGame.title);
  if (iframeEl) {
    iframeStage.innerHTML = '';
    iframeStage.appendChild(iframeEl);
  }
});

playerFullscreenBtn.addEventListener('click', () => {
  if (iframeStage.requestFullscreen) {
    iframeStage.requestFullscreen().catch(() => {});
  }
});

playerCloseBtn.addEventListener('click', closePlayer);

clearRecentBtn.addEventListener('click', () => {
  recentIds = [];
  localStorage.removeItem(STORAGE_RECENT);
  renderRecentStrip();
});

// Hero Buttons
playFeaturedBtn.addEventListener('click', () => {
  if (allGames[0]) launchGame(allGames[0]);
});

randomGameBtn.addEventListener('click', () => {
  if (!allGames.length) return;
  const pick = allGames[Math.floor(Math.random() * allGames.length)];
  launchGame(pick);
});

// Add Custom Game Modal
function openAddModal() {
  addFormError.classList.add('hidden');
  addGameModal.classList.remove('hidden');
}

function closeAddModal() {
  addGameModal.classList.add('hidden');
}

openAddGameBtn.addEventListener('click', openAddModal);
footerAddBtn.addEventListener('click', openAddModal);
closeAddModalBtn.addEventListener('click', closeAddModal);
cancelAddModalBtn.addEventListener('click', closeAddModal);

addGameModal.addEventListener('click', e => {
  if (e.target === addGameModal) closeAddModal();
});

addGameForm.addEventListener('submit', e => {
  e.preventDefault();
  addFormError.classList.add('hidden');

  const titleEl = /** @type {HTMLInputElement} */ (document.getElementById('gameTitleInput'));
  const catEl = /** @type {HTMLSelectElement} */ (document.getElementById('gameCategoryInput'));
  const ctrlEl = /** @type {HTMLInputElement} */ (document.getElementById('gameControlsInput'));
  const iframeEl = /** @type {HTMLTextAreaElement} */ (document.getElementById('gameIframeInput'));
  const descEl = /** @type {HTMLInputElement} */ (document.getElementById('gameDescInput'));

  const title = titleEl.value.trim();
  const category = catEl.value;
  const controls = ctrlEl.value.trim() || 'Keyboard / Mouse';
  const rawEmbed = iframeEl.value.trim();
  const description = descEl.value.trim() || 'Custom iframe game added locally to your shelf.';

  let srcUrl = '';
  if (rawEmbed.toLowerCase().includes('<iframe')) {
    const doc = new DOMParser().parseFromString(rawEmbed, 'text/html');
    const tag = doc.querySelector('iframe');
    srcUrl = tag ? (tag.getAttribute('src') || '').trim() : '';
  } else {
    srcUrl = rawEmbed;
  }

  if (!isSafeIframeUrl(srcUrl)) {
    addFormError.textContent = 'Please enter a valid <iframe> tag or an https:// or /games/... URL.';
    addFormError.classList.remove('hidden');
    return;
  }

  const sanitizedTitle = title.replace(/"/g, '&quot;');
  const sanitizedSrc = srcUrl.replace(/"/g, '&quot;');
  const normalizedIframe = `<iframe src="${sanitizedSrc}" title="${sanitizedTitle}" loading="lazy" allowfullscreen></iframe>`;

  /** @type {GameEntry} */
  const newGame = {
    id: `custom-${Date.now()}`,
    title,
    category,
    controls,
    description,
    thumbnail: null,
    accent: '#f59e0b',
    iframe: normalizedIframe,
    isCustom: true
  };

  const custom = readJsonStorage(STORAGE_CUSTOM, []);
  const nextCustom = Array.isArray(custom) ? [...custom, newGame] : [newGame];
  localStorage.setItem(STORAGE_CUSTOM, JSON.stringify(nextCustom));

  mergeCatalog();
  renderAll();
  addGameForm.reset();
  closeAddModal();
  launchGame(newGame);
});

// JSON Inspector Modal
function openJsonModal() {
  jsonPreview.textContent = JSON.stringify(allGames, null, 2);
  jsonModal.classList.remove('hidden');
}

function closeJsonModal() {
  jsonModal.classList.add('hidden');
}

openJsonBtn.addEventListener('click', openJsonModal);
footerJsonBtn.addEventListener('click', openJsonModal);
closeJsonModalBtn.addEventListener('click', closeJsonModal);

jsonModal.addEventListener('click', e => {
  if (e.target === jsonModal) closeJsonModal();
});

copyJsonBtn.addEventListener('click', () => {
  navigator.clipboard?.writeText(JSON.stringify(allGames, null, 2)).then(() => {
    copyJsonBtn.textContent = 'Copied';
    setTimeout(() => {
      copyJsonBtn.textContent = 'Copy JSON';
    }, 1400);
  }).catch(() => {});
});

// Global Escape closes modals or active game
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!addGameModal.classList.contains('hidden')) closeAddModal();
    else if (!jsonModal.classList.contains('hidden')) closeJsonModal();
    else if (activeGame) closePlayer();
  }
});

// Boot
loadCatalog();
