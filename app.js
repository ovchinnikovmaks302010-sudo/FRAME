
const STORAGE_KEY = "frame_collection";
const RECENT_KEY = "frame_recent_recommendations_v1";
const DIARY_KEY = "frame_movie_diary_v1";
const PROFILES_KEY = "frame_profiles_v1";
const ACTIVE_PROFILE_KEY = "frame_active_profile_v1";
const LAST_CATALOG_PAGE_KEY = "frame_last_catalog_page_v1";
const RECENT_LIMIT = 30;
const ACTIVE_SPACE_ID = "personal-space";

let profiles = [];
let activeProfileId = "";
let editingProfileId = "";
let currentPage = "home";
let previousPage = "home";

const genreNames = {
  28: "Боевик", 12: "Приключения", 16: "Мультфильм",
  35: "Комедия", 80: "Криминал", 99: "Документальный",
  18: "Драма", 10751: "Семейный", 14: "Фэнтези",
  36: "История", 27: "Ужасы", 10402: "Музыка",
  9648: "Детектив", 10749: "Мелодрама", 878: "Фантастика",
  10770: "ТВ-фильм", 53: "Триллер", 10752: "Военный", 37: "Вестерн"
};

const $ = selector => document.querySelector(selector);

const movieGrid = $("#movieGrid");
const collectionGrid = $("#collectionGrid");
const modal = $("#movieModal");
const modalContent = $("#modalContent");
const searchInput = $("#searchInput");
const searchButton = $("#searchButton");
const loadMoreButton = $("#loadMoreButton");
const catalogStatus = $("#catalogStatus");

let movies = [];
let page = 1;
let searchMode = false;
let currentQuery = "";
let isLoading = false;
let isRecommending = false;
let collection = [];
let recentRecommendations = [];
let diaryEntries = [];

let activeFilters = {
  genre: "",
  year: "",
  minRating: "",
  runtime: "any",
  mood: "",
  ageRating: ""
};

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

const DEFAULT_AVATAR = `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="32" fill="#7655b8"/><path d="M32 32.5c8 0 14-6.7 14-15S40 3 32 3 18 9.2 18 17.5s6 15 14 15Zm0 5C17.6 37.5 7 46 7 57v7h50v-7c0-11-10.6-19.5-25-19.5Z" fill="#fff"/></svg>`;

function profileSettings(profile = profiles.find(item => item.id === activeProfileId)) {
  if (!profile) return { theme: "dark", animations: true, notifications: false };
  profile.settings = profile.settings && typeof profile.settings === "object" ? profile.settings : {};
  if (!["dark", "light", "violet"].includes(profile.settings.theme)) profile.settings.theme = "dark";
  if (typeof profile.settings.animations !== "boolean") profile.settings.animations = true;
  if (typeof profile.settings.notifications !== "boolean") profile.settings.notifications = false;
  return profile.settings;
}

function applyProfileSettings() {
  const settings = profileSettings();
  document.body.dataset.theme = settings.theme;
  document.body.classList.toggle("reduce-motion", !settings.animations);
  if ($("#profileThemeSelect")) $("#profileThemeSelect").value = settings.theme;
  if ($("#profileAnimationsToggle")) $("#profileAnimationsToggle").checked = settings.animations;
  updateNotificationStatus();
}

function saveProfileSettings() {
  persistProfiles();
  applyProfileSettings();
}

function updateNotificationStatus() {
  const status = $("#notificationStatus");
  const button = $("#enableNotificationsButton");
  if (!status || !button) return;

  if (!("Notification" in window)) {
    status.textContent = "Этот браузер не поддерживает уведомления";
    button.disabled = true;
    button.textContent = "Недоступно";
    return;
  }

  const p = Notification.permission;
  status.textContent = p === "granted"
    ? "Разрешены в браузере"
    : p === "denied"
      ? "Заблокированы в настройках браузера"
      : "Разрешение ещё не запрошено";

  button.textContent = p === "granted" ? "Проверить" : "Включить";
  button.disabled = p === "denied";
}

function exportActiveProfile() {
  persistActiveProfile();
  const p = profiles.find(item => item.id === activeProfileId);
  if (!p) return;

  const data = {
    format: "FRAME_PROFILE_BACKUP",
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: {
      name: p.name,
      collection: p.collection || [],
      diary: p.diary || [],
      settings: profileSettings(p)
    }
  };

  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  );

  const a = document.createElement("a");
  a.href = url;
  a.download = `frame-${(p.name || "profile").replace(/[^a-zа-яё0-9_-]/gi, "_")}-backup.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Резервная копия подготовлена");
}

async function importActiveProfile(file) {
  if (!file) return;

  try {
    const backup = JSON.parse(await file.text());
    const data = backup && backup.profile;

    if (
      backup.format !== "FRAME_PROFILE_BACKUP" ||
      backup.version !== 1 ||
      !data ||
      !Array.isArray(data.collection) ||
      !Array.isArray(data.diary)
    ) {
      throw new Error("Неподдерживаемый формат резервной копии");
    }

    const p = profiles.find(item => item.id === activeProfileId);
    if (!p) return;

    if (!confirm("Импорт заменит коллекцию и кинодневник текущего профиля. Продолжить?")) return;

    p.name = String(data.name || p.name || "Мой профиль").slice(0, 24);
    p.collection = data.collection;
    p.diary = data.diary;
    p.settings = {
      theme: ["dark", "light", "violet"].includes(data.settings?.theme)
        ? data.settings.theme : "dark",
      animations: typeof data.settings?.animations === "boolean"
        ? data.settings.animations : true,
      notifications: typeof data.settings?.notifications === "boolean"
        ? data.settings.notifications : false,
      reminders: Array.isArray(data.settings?.reminders)
        ? data.settings.reminders : []
    };

    persistProfiles();
    loadActiveProfileData();
    loadCollection();
    renderCollection();
    renderDiary();
    updateProfileUI();
    renderProfileList();
    editProfile(activeProfileId);
    applyProfileSettings();
    showToast("Данные профиля восстановлены");
  } catch (e) {
    showToast(e.message || "Не удалось прочитать файл");
  }
}

// Профили и личные данные
function readStoredArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function persistProfiles() {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

function persistActiveProfile() {
  const profile = profiles.find(item => item.id === activeProfileId);
  if (!profile) return;

  profile.collection = collection;
  profile.diary = diaryEntries;
  persistProfiles();
}

function initializeProfiles() {
  const savedProfiles = readStoredArray(PROFILES_KEY);

  if (savedProfiles.length) {
    profiles = savedProfiles
      .filter(item => item && typeof item.id === "string")
      .map(item => ({
        id: item.id,
        name: String(item.name || "Мой профиль").slice(0, 24),
        avatar: "",
        collection: Array.isArray(item.collection) ? item.collection : [],
        diary: Array.isArray(item.diary) ? item.diary : [],
        settings: item.settings && typeof item.settings === "object" ? item.settings : {}
      }));
  }

  if (!profiles.length) {
    profiles = [{
      id: "profile-main",
      name: "",
      avatar: "",
      collection: readStoredArray(STORAGE_KEY),
      diary: readStoredArray(DIARY_KEY),
      settings: { theme: "dark", animations: true, notifications: false }
    }];
    persistProfiles();
  }

  const savedActiveId = localStorage.getItem(ACTIVE_PROFILE_KEY);
  activeProfileId = profiles.some(item => item.id === savedActiveId)
    ? savedActiveId
    : profiles[0].id;

  localStorage.setItem(ACTIVE_PROFILE_KEY, activeProfileId);
  loadActiveProfileData();
}

function loadActiveProfileData() {
  const profile = profiles.find(item => item.id === activeProfileId) || profiles[0];
  if (!profile) return;

  activeProfileId = profile.id;
  collection = Array.isArray(profile.collection) ? [...profile.collection] : [];
  diaryEntries = Array.isArray(profile.diary) ? [...profile.diary] : [];
  localStorage.setItem(ACTIVE_PROFILE_KEY, activeProfileId);
}

function loadCollection() {
  const counter = $("#watchedCount");
  if (counter) counter.textContent = collection.length;
}

function saveCollection() {
  persistActiveProfile();
  const counter = $("#watchedCount");
  if (counter) counter.textContent = collection.length;
}

function isInCollection(movie) {
  return collection.some(item => item.id === movie.id);
}

function updateProfileUI() {
  const profile = profiles.find(item => item.id === activeProfileId);
  if (!profile) return;

  const sidebarName = document.querySelector(".family-card strong");
  const headerName = document.querySelector(".profile span");
  const sidebarAvatar = document.querySelector(".family-icon");
  const headerAvatar = document.querySelector(".profile .avatar");

  const displayName = profile.name || "Новый профиль";
  if (sidebarName) sidebarName.textContent = displayName;
  if (headerName) headerName.textContent = displayName;
  if (sidebarAvatar) sidebarAvatar.innerHTML = DEFAULT_AVATAR;
  if (headerAvatar) headerAvatar.innerHTML = DEFAULT_AVATAR;
  if ($("#profileDisplayName")) $("#profileDisplayName").textContent = displayName;
  if ($("#profileLargeAvatar")) $("#profileLargeAvatar").innerHTML = DEFAULT_AVATAR;
  if ($("#profileCollectionCount")) $("#profileCollectionCount").textContent = `${collection.length} фильмов`;
  if ($("#profileDiaryCount")) $("#profileDiaryCount").textContent = `${diaryEntries.length} записей`;
}

function renderProfileList() {
  const list = $("#profileList");
  if (!list) return;

  list.innerHTML = profiles.map(profile => `
    <div class="profile-option ${profile.id === activeProfileId ? "is-active" : ""}">
      <div class="profile-option-avatar">${DEFAULT_AVATAR}</div>
      <div class="profile-option-info">
        <strong>${escapeHTML(profile.name || "Без имени")}</strong>
        <small>${profile.id === activeProfileId ? "Текущий профиль" : "Личный профиль"}</small>
      </div>
      <div class="profile-option-actions">
        ${profile.id !== activeProfileId
          ? `<button type="button" class="profile-use-btn" data-use-profile="${escapeHTML(profile.id)}">Переключиться</button>`
          : `<span class="profile-current-label">Вы используете этот профиль</span>`}
      </div>
    </div>
  `).join("");

  list.querySelectorAll("[data-use-profile]").forEach(button => {
    button.addEventListener("click", () => setActiveProfile(button.dataset.useProfile));
  });

  list.querySelectorAll("[data-edit-profile]").forEach(button => {
    button.addEventListener("click", () => editProfile(button.dataset.editProfile));
  });
}

function editProfile(profileId) {
  const profile = profiles.find(item => item.id === profileId);
  if (!profile) return;

  editingProfileId = profileId;
  $("#profileNameInput").value = profile.name || "";
  $("#deleteProfileButton").classList.toggle("hidden", profiles.length <= 1);
}

function setActiveProfile(profileId) {
  if (!profiles.some(item => item.id === profileId)) return;

  persistActiveProfile();
  activeProfileId = profileId;
  loadActiveProfileData();
  loadCollection();
  renderCollection();
  renderDiary();
  renderAwards();
  renderReminders();
  updateProfileUI();
  renderProfileList();
  editProfile(activeProfileId);
  applyProfileSettings();

  if (currentPage === "guide") loadAiChat();

  showToast("Профиль переключён");
}

function createProfile() {
  const profile = {
    id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    avatar: "",
    collection: [],
    diary: [],
    settings: { theme: "dark", animations: true, notifications: false }
  };

  profiles.push(profile);
  persistProfiles();
  setActiveProfile(profile.id);
  editProfile(profile.id);
  renderProfileList();
  $("#profileNameInput")?.focus();
}

function saveProfileChanges() {
  const profile = profiles.find(item => item.id === editingProfileId);
  const name = $("#profileNameInput").value.trim();

  if (!profile) return;
  if (!name) {
    showToast("Введите имя профиля");
    return;
  }

  profile.name = name.slice(0, 24);
  profile.avatar = "";
  persistProfiles();
  updateProfileUI();
  renderProfileList();
  editProfile(profile.id);
  showToast("Профиль сохранён");
}

function deleteEditingProfile() {
  if (profiles.length <= 1) {
    showToast("Нельзя удалить единственный профиль");
    return;
  }

  const deletedId = editingProfileId;
  persistActiveProfile();
  profiles = profiles.filter(item => item.id !== deletedId);

  if (activeProfileId === deletedId) {
    activeProfileId = profiles[0].id;
    loadActiveProfileData();
    loadCollection();
    renderCollection();
    renderDiary();
    updateProfileUI();
  }

  persistProfiles();
  renderProfileList();
  editProfile(activeProfileId);
  updateProfileUI();
  showToast("Профиль удалён");
}

function openProfilePage() {
  previousPage = currentPage === "profile" ? previousPage : currentPage;
  renderProfileList();
  editProfile(activeProfileId);
  showPage("profile");
}

function returnFromProfilePage() {
  showPage(previousPage === "profile" ? "home" : previousPage);
}

// Кинодневник
function loadDiary() {
  diaryEntries = Array.isArray(diaryEntries)
    ? diaryEntries.filter(entry => entry && entry.movie && entry.movie.id)
    : [];
}

function saveDiary() {
  persistActiveProfile();
}

function getDiaryEntry(movie) {
  return diaryEntries.find(entry => entry.movie.id === movie.id);
}

function formatDiaryDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Дата не указана";
  return date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function renderDiary() {
  const grid = $("#diaryGrid");
  const empty = $("#diaryEmpty");
  const count = $("#diaryCount");
  if (!grid) return;

  grid.innerHTML = "";
  const sortedEntries = [...diaryEntries].sort(
    (a, b) => new Date(b.watchedAt) - new Date(a.watchedAt)
  );

  sortedEntries.forEach(entry => {
    const card = movieCard(entry.movie);
    card.classList.add("diary-card");

    const details = document.createElement("div");
    details.className = "diary-card-details";
    details.innerHTML = `
      <span>Просмотрено: ${escapeHTML(formatDiaryDate(entry.watchedAt))}</span>
      ${entry.personalRating ? `<span class="diary-personal-rating">Ваша оценка: ★ ${escapeHTML(entry.personalRating)}/10</span>` : ""}
      ${entry.note ? `<p>${escapeHTML(entry.note)}</p>` : ""}
      <button class="diary-remove-btn" type="button">Убрать из дневника</button>
    `;

    details.querySelector(".diary-remove-btn").addEventListener("click", event => {
      event.stopPropagation();
      diaryEntries = diaryEntries.filter(item => item.movie.id !== entry.movie.id);
      saveDiary();
      renderDiary();
      renderAwards();
      showToast("Запись удалена из кинодневника");
    });

    card.appendChild(details);
    grid.appendChild(card);
  });

  if (empty) empty.classList.toggle("hidden", diaryEntries.length > 0);
  if (count) count.textContent = String(diaryEntries.length);
}

function saveMovieToDiary(movie) {
  const ratingInput = $("#diaryRating");
  const noteInput = $("#diaryNote");
  const existing = getDiaryEntry(movie);
  const now = new Date().toISOString();

  const entry = {
    id: existing?.id || `diary-${movie.tmdbId || movie.id}`,
    movie,
    watchedAt: existing?.watchedAt || now,
    personalRating: ratingInput ? ratingInput.value : "",
    note: noteInput ? noteInput.value.trim() : "",
    profileId: activeProfileId,
    spaceId: ACTIVE_SPACE_ID
  };

  diaryEntries = [entry, ...diaryEntries.filter(item => item.movie.id !== movie.id)];
  saveDiary();
  renderDiary();
  renderAwards();
  showToast(existing ? "Запись в кинодневнике обновлена" : "Фильм добавлен в кинодневник");
  openMovie(movie);
}

// История рекомендаций
function loadRecentRecommendations() {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    recentRecommendations = Array.isArray(saved)
      ? saved.map(String).slice(0, RECENT_LIMIT)
      : [];
  } catch {
    recentRecommendations = [];
  }
}

function saveRecentRecommendations() {
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentRecommendations));
}

function rememberRecommendations(list) {
  const ids = list.map(movie => String(movie.tmdbId)).filter(Boolean);
  recentRecommendations = [
    ...ids,
    ...recentRecommendations.filter(id => !ids.includes(id))
  ].slice(0, RECENT_LIMIT);
  saveRecentRecommendations();
}

// Уведомления
function showToast(message) {
  const toast = $("#toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  setTimeout(() => toast.classList.remove("show"), 2100);
}

// Преобразование фильма TMDB
function normalizeMovie(movie) {
  const genres = Array.isArray(movie.genre_ids)
    ? movie.genre_ids.map(id => genreNames[id]).filter(Boolean)
    : [];

  return {
    id: `tmdb-${movie.id}`,
    tmdbId: movie.id,
    title: movie.title || movie.original_title || "Без названия",
    year: movie.release_date ? movie.release_date.slice(0, 4) : "—",
    genre: genres.join(" · ") || "Жанр не указан",
    rating: Number(movie.vote_average || 0).toFixed(1),
    poster: movie.poster_path
      ? `https://image.tmdb.org/t/p/w500${movie.poster_path}`
      : "",
    description: movie.overview || "Описание пока недоступно."
  };
}

// Карточка фильма
function movieCard(movie) {
  const card = document.createElement("article");
  card.className = "movie-card";

  card.innerHTML = `
    <div class="poster-wrap">
      <img src="${escapeHTML(movie.poster || "")}" alt="${escapeHTML(movie.title)}" loading="lazy" onerror="this.style.opacity='.15'">
      <div class="poster-overlay"></div>
      <span class="movie-rating">★ ${escapeHTML(movie.rating)}</span>
    </div>
    <div class="movie-info">
      <h3>${escapeHTML(movie.title)}</h3>
      <p>${escapeHTML(movie.year)} · ${escapeHTML(movie.genre)}</p>
    </div>
  `;

  card.addEventListener("click", () => openMovie(movie));
  return card;
}

function renderMovies() {
  if (!movieGrid) return;
  movieGrid.innerHTML = "";
  movies.forEach(movie => movieGrid.appendChild(movieCard(movie)));
}

function renderCollection() {
  if (!collectionGrid) return;

  collectionGrid.innerHTML = "";
  collection.forEach(movie => collectionGrid.appendChild(movieCard(movie)));

  const empty = $("#collectionEmpty");
  if (empty) empty.classList.toggle("hidden", collection.length > 0);
  saveCollection();
}

function renderAll() {
  renderMovies();
  renderCollection();
}

// Ссылки на поиск фильма в онлайн-кинотеатрах
function getWatchLinks(title) {
  const query = encodeURIComponent(title);

  return [
    { name: "Кинопоиск", url: `https://www.kinopoisk.ru/index.php?kp_query=${query}` },
    { name: "VK Видео", url: `https://vk.com/video?q=${query}` },
    { name: "Wink", url: `https://wink.ru/search?query=${query}` },
    { name: "Иви", url: `https://www.ivi.ru/search/?q=${query}` },
    { name: "Okko", url: `https://okko.tv/search?text=${query}` },
    { name: "YouTube", url: `https://www.youtube.com/results?search_query=${query}` }
  ];
}

// Открытие фильма
function openMovie(movie, options = {}) {
  const isSaved = isInCollection(movie);
  const watchLinks = getWatchLinks(movie.title);
  const isRecommendation = options.fromRecommendation === true;
  const diaryEntry = getDiaryEntry(movie);

  modalContent.innerHTML = `
    <div class="modal-movie">
      <img src="${escapeHTML(movie.poster || "")}" alt="${escapeHTML(movie.title)}">
      <div>
        <div class="eyebrow muted">ФИЛЬМ FRAME</div>
        <h2>${escapeHTML(movie.title)}</h2>
        <div class="modal-meta">${escapeHTML(movie.year)} · ${escapeHTML(movie.genre)} · ★ ${escapeHTML(movie.rating)}</div>
        <p class="modal-description">${escapeHTML(movie.description)}</p>

        ${isRecommendation ? `
          <div class="recommendation-reason">
            <h3>Почему именно он?</h3>
            <p>Этот фильм попал в случайную подборку из каталога TMDB. FRAME исключил недавние рекомендации и фильмы, уже добавленные в вашу коллекцию.</p>
          </div>
        ` : ""}

        <div class="modal-actions modal-actions-row">
          <button class="secondary-btn" id="saveMovie">${isSaved ? "✓ Уже в коллекции" : "+ Добавить в коллекцию"}</button>
        </div>

        <section class="diary-editor">
          <div class="diary-editor-heading">
            <h3>${diaryEntry ? "Запись в кинодневнике" : "Уже посмотрели?"}</h3>
            <p>${diaryEntry ? `Добавлено ${escapeHTML(formatDiaryDate(diaryEntry.watchedAt))}` : "Сохраните просмотр, личную оценку и впечатления."}</p>
          </div>
          <label class="diary-field">
            <span>Ваша оценка</span>
            <select id="diaryRating">
              <option value="">Пока без оценки</option>
              ${Array.from({ length: 10 }, (_, index) => 10 - index).map(value => `
                <option value="${value}" ${String(diaryEntry?.personalRating || "") === String(value) ? "selected" : ""}>${value}/10</option>
              `).join("")}
            </select>
          </label>
          <label class="diary-field">
            <span>Заметка о фильме</span>
            <textarea id="diaryNote" rows="2" maxlength="500" placeholder="Что запомнилось? Какие впечатления?">${escapeHTML(diaryEntry?.note || "")}</textarea>
          </label>
          <button class="primary-btn diary-save-btn" id="saveDiaryEntry">${diaryEntry ? "Сохранить изменения" : "Отметить просмотренным"}</button>
        </section>

        <div class="watch-section">
          <h3>Где смотреть</h3>
          <p>Найти этот фильм в онлайн-кинотеатрах:</p>
          <a class="secondary-btn watch-primary-btn" href="${watchLinks[0].url}" target="_blank" rel="noopener noreferrer">Смотреть / найти на Кинопоиске ↗</a>
          <p class="watch-more-label">Или выбрать другой сервис:</p>
          <div class="watch-links">
            ${watchLinks.slice(1).map(service => `
              <a href="${service.url}" target="_blank" rel="noopener noreferrer">${service.name}</a>
            `).join("")}
          </div>
          <small>FRAME открывает поиск фильма на выбранном сервисе. Доступность фильма зависит от самого сервиса.</small>
        </div>
      </div>
    </div>
  `;

  $("#saveMovie").addEventListener("click", () => {
    if (isInCollection(movie)) {
      collection = collection.filter(item => item.id !== movie.id);
      showToast("Фильм удалён из коллекции");
    } else {
      collection.push(movie);
      showToast("Фильм добавлен в коллекцию");
    }

    renderCollection();
    openMovie(movie, options);
  });

  $("#saveDiaryEntry").addEventListener("click", () => saveMovieToDiary(movie));
  modal.classList.remove("hidden");
}

// Исключения для случайного подбора
function getExcludedIds() {
  const ids = new Set(recentRecommendations);
  collection.forEach(movie => {
    if (movie.tmdbId) ids.add(String(movie.tmdbId));
  });
  return [...ids];
}

// Случайная подборка с сервера
async function showRecommendations() {
  if (isRecommending) return;

  isRecommending = true;
  const pickButton = $("#pickButton");

  if (pickButton) {
    pickButton.disabled = true;
    pickButton.textContent = "Подбираем...";
  }

  modalContent.innerHTML = `
    <div class="eyebrow muted">ВЫБОР FRAME</div>
    <div class="recommend-title">Ищем фильмы для вечера...</div>
    <p class="modal-description">Проверяем каталог и исключаем недавние рекомендации.</p>
  `;

  modal.classList.remove("hidden");

  try {
    const excluded = getExcludedIds();
    const url = new URL("/api/random-movies", window.location.origin);
    url.searchParams.set("count", "3");
    if (excluded.length) url.searchParams.set("exclude", excluded.join(","));

    const response = await fetch(url);
    if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);

    const data = await response.json();
    if (data.error) throw new Error(data.error);

    const uniqueMovies = new Map();

    (data.results || []).forEach(rawMovie => {
      const movie = normalizeMovie(rawMovie);
      if (!getExcludedIds().includes(String(movie.tmdbId))) {
        uniqueMovies.set(String(movie.tmdbId), movie);
      }
    });

    const recommendations = [...uniqueMovies.values()];

    if (!recommendations.length) {
      modalContent.innerHTML = `
        <div class="eyebrow muted">ВЫБОР FRAME</div>
        <div class="recommend-title">Пока не нашли подходящие фильмы</div>
        <p class="modal-description">Попробуйте ещё раз немного позже.</p>
        <button class="secondary-btn" id="recommendAgain">Попробовать снова</button>
      `;
      $("#recommendAgain").addEventListener("click", showRecommendations);
      return;
    }

    rememberRecommendations(recommendations);

    modalContent.innerHTML = `
      <div class="eyebrow muted">ВЫБОР FRAME</div>
      <div class="recommend-title">Что посмотрим сегодня?</div>
      <p class="modal-description">${recommendations.length === 3
        ? "Три варианта из разных частей каталога TMDB."
        : `Удалось найти только ${recommendations.length} подходящих вариантов.`}</p>
      <div class="recommend-list">
        ${recommendations.map((movie, index) => `
          <div class="recommend-item" data-index="${index}">
            <img src="${escapeHTML(movie.poster || "")}" alt="">
            <div>
              <strong>${escapeHTML(movie.title)}</strong>
              <small>${escapeHTML(movie.year)} · ★ ${escapeHTML(movie.rating)} · ${escapeHTML(movie.genre)}</small>
            </div>
          </div>
        `).join("")}
      </div>
      <button class="secondary-btn" id="recommendAgain">Ещё варианты</button>
    `;

    modalContent.querySelectorAll(".recommend-item").forEach(item => {
      item.addEventListener("click", () => {
        openMovie(recommendations[Number(item.dataset.index)], { fromRecommendation: true });
      });
    });

    $("#recommendAgain").addEventListener("click", showRecommendations);
  } catch (error) {
    console.error("Ошибка подбора:", error);

    modalContent.innerHTML = `
      <div class="eyebrow muted">ВЫБОР FRAME</div>
      <div class="recommend-title">Не удалось подобрать фильмы</div>
      <p class="modal-description">Проверьте, работает ли сервер FRAME.</p>
      <button class="secondary-btn" id="recommendAgain">Попробовать снова</button>
    `;

    $("#recommendAgain").addEventListener("click", showRecommendations);
  } finally {
    isRecommending = false;

    if (pickButton) {
      pickButton.disabled = false;
      pickButton.textContent = "Выбрать фильм на сегодня";
    }
  }
}

// Чтение фильтров из интерфейса
function readFilters() {
  activeFilters = {
    genre: $("#filterGenre")?.value || "",
    year: $("#filterYear")?.value || "",
    minRating: $("#filterRating")?.value || "",
    runtime: $("#filterRuntime")?.value || "any",
    mood: $("#filterMood")?.value || "",
    ageRating: $("#filterAge")?.value || ""
  };
}

function getMoviesUrl() {
  const url = new URL("/api/movies", window.location.origin);
  url.searchParams.set("page", String(page));

  if (activeFilters.genre) url.searchParams.set("genre", activeFilters.genre);
  if (activeFilters.year) url.searchParams.set("year", activeFilters.year);
  if (activeFilters.minRating) url.searchParams.set("minRating", activeFilters.minRating);
  if (activeFilters.mood) url.searchParams.set("mood", activeFilters.mood);
  if (activeFilters.ageRating) url.searchParams.set("ageRating", activeFilters.ageRating);

  if (activeFilters.runtime === "short") url.searchParams.set("maxRuntime", "90");
  if (activeFilters.runtime === "medium") {
    url.searchParams.set("minRuntime", "90");
    url.searchParams.set("maxRuntime", "120");
  }
  if (activeFilters.runtime === "long") url.searchParams.set("minRuntime", "120");

  return url;
}

async function applyFilters() {
  readFilters();
  searchMode = false;
  currentQuery = "";
  if (searchInput) searchInput.value = "";

  await loadMovies(true);

  const activeCount = [
    activeFilters.genre,
    activeFilters.year,
    activeFilters.minRating,
    activeFilters.runtime !== "any" ? activeFilters.runtime : "",
    activeFilters.mood,
    activeFilters.ageRating
  ].filter(Boolean).length;

  showToast(activeCount > 0 ? `Фильтры применены: ${activeCount}` : "Показан весь каталог");
}

function resetFilters() {
  ["filterGenre", "filterYear", "filterRating", "filterRuntime", "filterMood", "filterAge"].forEach(id => {
    const element = document.getElementById(id);
    if (element) element.value = id === "filterRuntime" ? "any" : "";
  });

  activeFilters = {
    genre: "", year: "", minRating: "", runtime: "any", mood: "", ageRating: ""
  };

  searchMode = false;
  currentQuery = "";
  if (searchInput) searchInput.value = "";

  loadMovies(true);
  showToast("Фильтры сброшены");
}

// Выбираем случайную стартовую страницу каталога.
// Не повторяем предыдущую стартовую страницу.
function getRandomCatalogPage() {
  const previousCatalogPage = Number(
    localStorage.getItem(LAST_CATALOG_PAGE_KEY)
  );

  const maxPage = 500;
  let randomPage = 1;

  if (maxPage > 1) {
    do {
      randomPage = Math.floor(Math.random() * maxPage) + 1;
    } while (randomPage === previousCatalogPage);
  }

  localStorage.setItem(LAST_CATALOG_PAGE_KEY, String(randomPage));
  return randomPage;
}

async function loadMovies(reset = false, randomStart = false) {
  if (isLoading) return;

  if (reset) {
    page = randomStart ? getRandomCatalogPage() : 1;
    movies = [];
    renderMovies();
  }

  isLoading = true;

  if (loadMoreButton) {
    loadMoreButton.disabled = true;
    loadMoreButton.textContent = "Загружаем...";
  }

  if (catalogStatus) catalogStatus.textContent = "Загружаем фильмы из TMDB...";

  try {
    const url = searchMode && currentQuery
      ? `/api/search?q=${encodeURIComponent(currentQuery)}`
      : getMoviesUrl();

    const response = await fetch(url);
    if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);

    const data = await response.json();
    if (data.error) throw new Error(data.error);

    const results = Array.isArray(data.results) ? data.results : [];
    const normalized = results.map(normalizeMovie);

    if (reset) {
      movies = normalized;
    } else {
      const existingIds = new Set(movies.map(movie => movie.id));
      normalized.forEach(movie => {
        if (!existingIds.has(movie.id)) movies.push(movie);
      });
    }

    renderMovies();

    const total = data.total_results || movies.length;
    if (catalogStatus) {
      catalogStatus.textContent = movies.length
        ? `Найдено фильмов: ${total.toLocaleString("ru-RU")}`
        : "Ничего не найдено.";
    }

    const hasMore = !searchMode && page < (data.total_pages || 1) && page < 500;
    if (loadMoreButton) loadMoreButton.classList.toggle("hidden", !hasMore);
  } catch (error) {
    console.error("Ошибка загрузки фильмов:", error);
    if (catalogStatus) catalogStatus.textContent = "Не удалось загрузить фильмы. Проверьте сервер.";
    showToast("Ошибка загрузки каталога");
  } finally {
    isLoading = false;

    if (loadMoreButton) {
      loadMoreButton.disabled = false;
      loadMoreButton.textContent = "Загрузить ещё";
    }
  }
}

async function searchMovies() {
  const query = searchInput.value.trim();

  if (!query) {
    searchMode = false;
    currentQuery = "";
    await loadMovies(true);
    return;
  }

  searchMode = true;
  currentQuery = query;
  await loadMovies(true);
}

// Навигация
function showPage(pageName) {
  const pageNames = {
    home: "Главная",
    collection: "Моя коллекция",
    history: "Кинодневник",
    awards: "Кинонаграды",
    reminders: "Напоминания",
    guide: "FRAME GUIDE",
    profile: "Профиль"
  };

  const targetPage = document.getElementById(`${pageName}Page`);

  if (!targetPage) {
    console.error(`Страница ${pageName}Page не найдена`);
    return;
  }

  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active-page");
  });

  targetPage.classList.add("active-page");

  document.querySelectorAll(".nav-link").forEach(button => {
    button.classList.toggle("active", button.dataset.page === pageName);
  });

  const pageNameElement = document.getElementById("pageName");

  if (pageNameElement) {
    pageNameElement.textContent = pageNames[pageName] || "FRAME";
  }

  currentPage = pageName;

  if (pageName === "guide") loadAiChat();
  if (pageName === "collection") renderCollection();
  if (pageName === "history") renderDiary();
  if (pageName === "awards") renderAwards();
  if (pageName === "reminders") renderReminders();
}

// Кинонаграды
const AWARD_DEFINITIONS = [
  { id: "first", icon: "🎬", title: "Первый кадр", description: "Добавить первый фильм в кинодневник.", test: entries => entries.length >= 1 },
  { id: "five", icon: "🍿", title: "Киноразминка", description: "Посмотреть 5 фильмов.", test: entries => entries.length >= 5 },
  { id: "ten", icon: "🎞️", title: "Киноман", description: "Посмотреть 10 фильмов.", test: entries => entries.length >= 10 },
  { id: "twentyfive", icon: "🏆", title: "Своя фильмография", description: "Посмотреть 25 фильмов.", test: entries => entries.length >= 25 },
  { id: "fifty", icon: "🌟", title: "Легенда кинозала", description: "Посмотреть 50 фильмов.", test: entries => entries.length >= 50 },
  { id: "rating", icon: "⭐", title: "Высшая оценка", description: "Поставить оценку 9 или 10 пяти фильмам.", test: entries => entries.filter(e => Number(e.personalRating) >= 9).length >= 5 },
  { id: "genres", icon: "🎭", title: "На все жанры", description: "Посмотреть фильмы пяти разных жанров.", test: entries => new Set(entries.flatMap(e => String(e.movie?.genre || "").split("·").map(x => x.trim()).filter(Boolean))).size >= 5 },
  { id: "week", icon: "📅", title: "Кинонеделя", description: "Посмотреть фильмы в три разных дня.", test: entries => new Set(entries.map(e => new Date(e.watchedAt).toDateString())).size >= 3 }
];

function renderAwards() {
  const grid = $("#awardsGrid");
  if (!grid) return;

  const earned = AWARD_DEFINITIONS.filter(award => award.test(diaryEntries));
  $("#earnedAwardsCount").textContent = String(earned.length);
  $("#totalAwardsCount").textContent = String(AWARD_DEFINITIONS.length);
  $("#awardsProgress").textContent = `${Math.round(earned.length / AWARD_DEFINITIONS.length * 100)}%`;

  grid.innerHTML = AWARD_DEFINITIONS.map(award => {
    const unlocked = award.test(diaryEntries);
    return `<article class="award-card ${unlocked ? "earned" : "locked"}">
      <div class="award-icon">${award.icon}</div>
      <div class="award-copy">
        <strong>${escapeHTML(award.title)}</strong>
        <p>${escapeHTML(award.description)}</p>
        <span>${unlocked ? "Получено" : "Пока не открыто"}</span>
      </div>
      <div class="award-state">${unlocked ? "✓" : "🔒"}</div>
    </article>`;
  }).join("");
}

// Напоминания
let reminderTimer = null;

function getReminders() {
  const settings = profileSettings();
  if (!Array.isArray(settings.reminders)) settings.reminders = [];
  return settings.reminders;
}

function saveReminders() {
  saveProfileSettings();
  renderReminders();
  scheduleReminderCheck();
}

function renderReminders() {
  const list = $("#remindersList");
  const empty = $("#remindersEmpty");
  if (!list) return;

  const items = getReminders().slice().sort((a, b) => new Date(a.at) - new Date(b.at));

  list.innerHTML = items.map(item => `
    <div class="reminder-item" data-reminder-id="${escapeHTML(item.id)}">
      <div>
        <strong>${escapeHTML(item.title)}</strong>
        <small>${new Date(item.at).toLocaleString("ru-RU")} · ${item.repeat === "daily" ? "Каждый день" : item.repeat === "weekly" ? "Каждую неделю" : "Один раз"}</small>
      </div>
      <button class="secondary-btn reminder-delete" type="button" aria-label="Удалить напоминание">Удалить</button>
    </div>
  `).join("");

  if (empty) empty.classList.toggle("hidden", items.length > 0);
}

function scheduleReminderCheck() {
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = setInterval(checkDueReminders, 15000);
  checkDueReminders();
}

function checkDueReminders() {
  const now = Date.now();
  const items = getReminders();
  let changed = false;

  items.forEach(item => {
    if (!item.enabled || new Date(item.at).getTime() > now) return;

    if (item.repeat === "daily" || item.repeat === "weekly") {
      const next = new Date(item.at);
      const step = item.repeat === "daily" ? 1 : 7;
      while (next.getTime() <= now) next.setDate(next.getDate() + step);
      item.at = next.toISOString();
    } else {
      item.enabled = false;
    }

    changed = true;

    if ("Notification" in window && Notification.permission === "granted" && profileSettings().notifications) {
      try {
        new Notification("FRAME — время для кино", { body: item.title });
      } catch {}
    } else {
      showToast(`Напоминание: ${item.title}`);
    }
  });

  if (changed) {
    persistProfiles();
    renderReminders();
  }
}

function createReminder() {
  const title = $("#reminderTitle").value.trim() || "Время для кино";
  const dateValue = $("#reminderDate").value;
  const at = new Date(dateValue);

  if (!dateValue || Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) {
    showToast("Выберите дату и время в будущем");
    return;
  }

  getReminders().push({
    id: `reminder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    at: at.toISOString(),
    repeat: $("#reminderRepeat").value,
    enabled: true
  });

  $("#reminderTitle").value = "";
  $("#reminderDate").value = "";
  saveReminders();
  showToast("Напоминание создано");
}

// =====================================================
// FRAME GUIDE — локальный помощник на готовых ответах
// =====================================================

function getAiStorageKey() {
  return `frame_ai_chat_${activeProfileId}`;
}

const GUIDE_WELCOME = "Привет! Я FRAME GUIDE. Помогу разобраться с функциями сервиса и подскажу, как выбрать фильм. Можешь нажать на один из готовых вопросов ниже или написать свой.";

function getGuideAnswer(question) {
  const q = question.toLowerCase().replace(/ё/g, "е");

  if (
    q.includes("что уме") ||
    q.includes("возможност") ||
    q.includes("что может") ||
    q.includes("расскажи о frame") ||
    q.includes("что такое frame")
  ) {
    return "FRAME — твой личный киногид. Здесь можно искать фильмы в каталоге TMDB, пользоваться фильтрами, получать случайные рекомендации, сохранять фильмы в коллекцию, вести кинодневник, ставить личные оценки, получать кинонаграды и создавать напоминания о просмотре. Также можно создавать отдельные профили и настраивать внешний вид сервиса.";
  }

  if (q.includes("коллекц") && (q.includes("добав") || q.includes("сохран") || q.includes("как"))) {
    return "Чтобы добавить фильм в коллекцию, открой главную страницу и выбери понравившийся фильм. В его карточке нажми «Добавить в коллекцию». После этого фильм появится в разделе «Моя коллекция». Там же его можно будет открыть или удалить из подборки.";
  }

  if (q.includes("коллекц") && (q.includes("удал") || q.includes("убрат"))) {
    return "Открой раздел «Моя коллекция», выбери нужный фильм и открой его карточку. Нажми кнопку «Уже в коллекции» — фильм будет удалён из твоей подборки. Сам фильм и запись в кинодневнике при этом не удаляются.";
  }

  if (q.includes("коллекц")) {
    return "В разделе «Моя коллекция» хранятся фильмы, которые ты хочешь сохранить на потом. Чтобы добавить фильм, открой его карточку в каталоге и нажми «Добавить в коллекцию».";
  }

  if (q.includes("дневник") || q.includes("просмотренн") || q.includes("отметить просмотр")) {
    return "Кинодневник хранит историю просмотренных фильмов. Открой карточку любого фильма и найди блок «Уже посмотрели?». Там можно нажать «Отметить просмотренным», поставить оценку от 1 до 10 и оставить заметку. Все записи появятся в разделе «Кинодневник». Если фильм уже есть в дневнике, его запись можно отредактировать.";
  }

  if (q.includes("профил") && (q.includes("созд") || q.includes("добав") || q.includes("втор"))) {
    return "Чтобы создать новый профиль, нажми на свой профиль в верхней части страницы или в боковом меню. Откроется раздел «Профиль». В блоке «Профили» нажми «Добавить профиль», введи имя и сохрани изменения. У каждого профиля будут собственные коллекция, кинодневник и настройки.";
  }

  if (q.includes("профил") && (q.includes("переключ") || q.includes("смен"))) {
    return "Открой раздел «Профиль», нажав на своё имя в верхней панели или боковом меню. В блоке «Профили» найди нужный профиль и нажми «Переключиться». FRAME загрузит его коллекцию, кинодневник и настройки.";
  }

  if (q.includes("профил") && q.includes("удал")) {
    return "Открой страницу «Профиль», выбери нужный профиль и нажми «Удалить профиль». Удаление необратимо, поэтому перед этим лучше экспортировать его резервную копию. Единственный оставшийся профиль удалить нельзя.";
  }

  if (q.includes("профил")) {
    return "Профили позволяют разделить коллекции и кинодневники разных пользователей. Управление находится на странице «Профиль»: там можно создавать профили, переключаться между ними, менять имя и удалять ненужные.";
  }

  if (q.includes("наград") || q.includes("достижен")) {
    return "Кинонаграды открываются автоматически на основе твоего кинодневника. Например, первая награда появляется после добавления первого просмотренного фильма, следующие — после 5, 10, 25 и 50 фильмов. Есть и специальные достижения за высокие оценки, разные жанры и активность в разные дни. Посмотреть прогресс можно в разделе «Кинонаграды».";
  }

  if (q.includes("напоминан")) {
    return "Открой раздел «Напоминания». В блоке «Новое напоминание» укажи название, дату и время, а также выбери повтор: один раз, каждый день или каждую неделю. Нажми «Создать напоминание». Для всплывающих уведомлений разреши их в настройках профиля. Важно: напоминания работают, пока FRAME открыт в браузере.";
  }

  if (q.includes("резервн") || q.includes("копи") || q.includes("экспорт") || q.includes("импорт") || q.includes("перенести данные")) {
    return "Резервная копия находится в разделе «Профиль», в блоке «Настройки FRAME» → «Данные профиля». Нажми «Экспортировать», чтобы сохранить JSON-файл с именем профиля, коллекцией, кинодневником и настройками. Для восстановления нажми «Импортировать» и выбери ранее сохранённый файл. Импорт заменит данные текущего профиля.";
  }

  if (q.includes("тем") || q.includes("оформлен") || q.includes("цвет")) {
    return "Открой раздел «Профиль» и найди блок «Настройки FRAME». В пункте «Тема оформления» можно выбрать тёмную, светлую или фиолетовую тему. Изменение применяется сразу и сохраняется отдельно для каждого профиля.";
  }

  if (q.includes("анимац") || q.includes("плавн") || q.includes("эффект")) {
    return "Управление анимациями находится в разделе «Профиль» → «Настройки FRAME». Переключатель «Анимации интерфейса» включает или отключает плавные переходы и эффекты. Настройка сохраняется отдельно для каждого профиля.";
  }

  if (q.includes("уведомлен")) {
    return "Чтобы включить уведомления, открой «Профиль» → «Настройки FRAME» и нажми «Включить» рядом с пунктом «Уведомления». Затем подтверди разрешение в браузере. Если уведомления ранее были заблокированы, разрешение нужно изменить в настройках самого браузера.";
  }

  if (q.includes("фильтр")) {
    return "На главной странице нажми кнопку «Фильтры» рядом со строкой поиска. Можно выбрать жанр, год выпуска, минимальный рейтинг, продолжительность, настроение и возрастной рейтинг. После выбора нажми «Показать фильмы». Чтобы убрать все параметры, нажми «Сбросить».";
  }

  if (q.includes("поиск") || q.includes("найти фильм") || q.includes("названи")) {
    return "На главной странице есть строка поиска. Введи название фильма и нажми «Найти» или Enter. FRAME покажет результаты из каталога TMDB. Если хочешь искать по жанру, году или рейтингу, воспользуйся кнопкой «Фильтры».";
  }

  if (
    q.includes("посоветуй фильм на вечер") ||
    q.includes("посоветуй кино") ||
    q.includes("фильм на вечер")
  ) {
    return "Конечно! Я подготовил для тебя несколько вариантов из каталога FRAME. Посмотри подборку — возможно, именно там найдётся фильм для сегодняшнего вечера.";
  }

  if (
    q.includes("случайн") ||
    q.includes("выбрать фильм") ||
    q.includes("рекомендац") ||
    q.includes("подобрать фильм") ||
    q.includes("не могу выб") ||
    q.includes("определиться")
  ) {
    return "Давай доверимся случаю! Я открыл подборку из каталога FRAME. Посмотри варианты и выбери тот, который больше понравится.";
  }

  if (q.includes("комеди") || q.includes("смешн") || q.includes("весел")) {
    return "Для лёгкого вечера попробуй поискать комедии. На главной странице открой «Фильтры», выбери жанр «Комедия» и нажми «Показать фильмы». Если хочется чего-то конкретного, можно дополнительно ограничить год выпуска и минимальный рейтинг.";
  }

  if (q.includes("детектив") || q.includes("расследован") || q.includes("загадк")) {
    return "Для вечера с загадками выбери жанр «Детектив» в фильтрах на главной странице. Можно добавить жанр «Триллер», если хочется больше напряжения. FRAME покажет фильмы из каталога TMDB, а ты сможешь открыть карточки и выбрать подходящий.";
  }

  if (q.includes("триллер") || q.includes("напряж") || q.includes("захватыва")) {
    return "Если хочется напряжённого сюжета, попробуй жанр «Триллер». Ещё можно посмотреть детективы или криминальные фильмы. Выбери нужный жанр в фильтрах на главной странице — так будет проще найти подходящий вариант.";
  }

  if (q.includes("боевик") || q.includes("экшен") || q.includes("экшн")) {
    return "Для динамичного вечера открой фильтры на главной странице и выбери жанр «Боевик». Можно также добавить приключения или криминал. Если не хочется выбирать вручную, попробуй кнопку «Выбрать фильм на сегодня».";
  }

  if (q.includes("фантаст") || q.includes("космос") || q.includes("будущ")) {
    return "Для фантастики выбери соответствующий жанр в фильтрах на главной странице. Если хочется чего-то более сказочного, попробуй также фэнтези. Можно дополнительно задать рейтинг и год выпуска.";
  }

  if (q.includes("ужас") || q.includes("страшн")) {
    return "Если хочется фильма ужасов, выбери жанр «Ужасы» в фильтрах каталога. Обрати внимание на возрастной рейтинг и описание фильма перед просмотром.";
  }

  if (q.includes("необыч") || q.includes("нестандарт") || q.includes("оригинал")) {
    return "Для необычного вечера попробуй случайную подборку на главной странице. Ещё можно выбрать малоизвестный для тебя жанр или установить более ранний год выпуска в фильтрах. Иногда самые интересные находки скрываются за пределами привычных подборок.";
  }

  if (q.includes("не могу выб") || q.includes("определиться") || q.includes("что посмотр")) {
    return "Тогда не будем долго выбирать: вернись на главную страницу и нажми «Выбрать фильм на сегодня». FRAME предложит несколько случайных вариантов из каталога. Если ни один не понравится, можно запросить ещё.";
  }

  if (q.includes("друз") || q.includes("компани")) {
    return "Для просмотра с друзьями можно начать с комедии, приключений или детектива — эти жанры часто хорошо подходят для совместного вечера. На главной странице выбери жанр в фильтрах или запусти случайную подборку FRAME.";
  }

  if (q.includes("спасибо")) {
    return "Всегда пожалуйста! Если появятся вопросы по FRAME, выбирай готовый вопрос или пиши прямо сюда.";
  }

  if (q.includes("привет") || q.includes("здравств")) {
    return "Привет! Я FRAME GUIDE. Могу объяснить, как пользоваться сервисом, рассказать о его функциях или подсказать, как найти фильм. Выбери один из готовых вопросов или напиши свой.";
  }

  return "Пока у меня нет готового ответа на этот вопрос. Я могу помочь с коллекцией, кинодневником, профилями, наградами, напоминаниями, настройками, поиском и выбором фильма. Попробуй сформулировать вопрос немного иначе или выбери один из предложенных вариантов.";
}

function loadAiChat() {
  let messages = [];

  try {
    messages = JSON.parse(localStorage.getItem(getAiStorageKey()) || "[]");
  } catch {
    messages = [];
  }

  if (!Array.isArray(messages)) messages = [];
  renderAiChat(messages);
}

function renderAiChat(messages) {
  const box = $("#aiChatMessages");
  const suggestions = $("#guideSuggestions");
  if (!box) return;

  box.innerHTML = "";

  const hasMessages = messages.length > 0;

  if (!hasMessages) {
    const welcome = document.createElement("div");
    welcome.className = "ai-message assistant";
    welcome.textContent = GUIDE_WELCOME;
    box.appendChild(welcome);
  } else {
    messages.forEach(message => {
      const item = document.createElement("div");
      item.className = `ai-message ${message.role === "user" ? "user" : "assistant"}`;
      item.textContent = message.content;
      box.appendChild(item);
    });
  }

  if (suggestions) {
    suggestions.classList.toggle("hidden", hasMessages);
  }

  box.scrollTop = box.scrollHeight;
}

function sendGuideMessage(content) {
  const cleanContent = String(content || "").trim();
  if (!cleanContent) return;

  let messages = [];

  try {
    messages = JSON.parse(localStorage.getItem(getAiStorageKey()) || "[]");
  } catch {
    messages = [];
  }

  if (!Array.isArray(messages)) messages = [];

  const question = cleanContent.toLowerCase().replace(/ё/g, "е");

  messages.push({ role: "user", content: cleanContent });
  messages.push({ role: "assistant", content: getGuideAnswer(cleanContent) });

  messages = messages.slice(-30);
  localStorage.setItem(getAiStorageKey(), JSON.stringify(messages));
  renderAiChat(messages);

  const status = $("#aiChatStatus");
  if (status) {
    status.textContent = "Ответ подготовлен FRAME GUIDE. История чата хранится отдельно для каждого профиля.";
  }

  const wantsRandomMovie =
    question.includes("посоветуй фильм на вечер") ||
    question.includes("посоветуй кино") ||
    question.includes("фильм на вечер") ||
    question.includes("не могу выб") ||
    question.includes("определиться") ||
    question.includes("что-нибудь необычное") ||
    question.includes("что нибудь необычное") ||
    question.includes("необычное") ||
    question.includes("случайн");

  if (wantsRandomMovie) {
    setTimeout(() => showRecommendations(), 350);
    return;
  }

  if (question.includes("комеди")) {
    const genreSelect = $("#filterGenre");
    if (genreSelect) {
      genreSelect.value = "35";
      showPage("home");
      applyFilters();
    }
    return;
  }

  if (question.includes("детектив")) {
    const genreSelect = $("#filterGenre");
    if (genreSelect) {
      genreSelect.value = "9648";
      showPage("home");
      applyFilters();
    }
    return;
  }

  if (question.includes("триллер")) {
    const genreSelect = $("#filterGenre");
    if (genreSelect) {
      genreSelect.value = "53";
      showPage("home");
      applyFilters();
    }
    return;
  }

  if (question.includes("боевик")) {
    const genreSelect = $("#filterGenre");
    if (genreSelect) {
      genreSelect.value = "28";
      showPage("home");
      applyFilters();
    }
    return;
  }

  if (question.includes("фантаст")) {
    const genreSelect = $("#filterGenre");
    if (genreSelect) {
      genreSelect.value = "878";
      showPage("home");
      applyFilters();
    }
  }
}

function sendAiMessage(event) {
  event.preventDefault();

  const input = $("#aiChatInput");
  if (!input) return;

  const content = input.value.trim();
  if (!content) return;

  sendGuideMessage(content);
  input.value = "";
  input.focus();
}

// События интерфейса
document.querySelectorAll(".nav-link").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

const pickButton = $("#pickButton");
if (pickButton) pickButton.addEventListener("click", showRecommendations);

const showAllButton = $("#showAllButton");
if (showAllButton) {
  showAllButton.addEventListener("click", () => showPage("collection"));
}

if (searchButton) searchButton.addEventListener("click", searchMovies);

if (searchInput) {
  searchInput.addEventListener("keydown", event => {
    if (event.key === "Enter") searchMovies();
  });
}

if (loadMoreButton) {
  loadMoreButton.addEventListener("click", async () => {
    if (searchMode || isLoading) return;
    page += 1;
    await loadMovies(false);
  });
}

// Панель фильтров
const filterToggle = $("#filterToggle");
const filtersPanel = $("#filtersPanel");

if (filterToggle && filtersPanel) {
  filterToggle.addEventListener("click", () => {
    const isOpen = !filtersPanel.classList.contains("hidden");
    filtersPanel.classList.toggle("hidden", isOpen);
    filterToggle.setAttribute("aria-expanded", String(!isOpen));
  });
}

$("#applyFilters")?.addEventListener("click", applyFilters);
$("#resetFilters")?.addEventListener("click", resetFilters);

// Закрытие окна фильма
$("#closeModal")?.addEventListener("click", () => modal.classList.add("hidden"));
$("#modalBackdrop")?.addEventListener("click", () => modal.classList.add("hidden"));

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && modal) modal.classList.add("hidden");
});

// Управление профилями
const profileTriggers = [
  document.querySelector(".family-card"),
  document.querySelector(".profile")
].filter(Boolean);

profileTriggers.forEach(trigger => {
  trigger.setAttribute("role", "button");
  trigger.setAttribute("tabindex", "0");
  trigger.setAttribute("aria-label", "Открыть страницу профиля");
  trigger.addEventListener("click", openProfilePage);

  trigger.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openProfilePage();
    }
  });
});

$("#profileBackButton")?.addEventListener("click", returnFromProfilePage);
$("#createProfileButton")?.addEventListener("click", createProfile);
$("#saveProfileButton")?.addEventListener("click", saveProfileChanges);
$("#deleteProfileButton")?.addEventListener("click", deleteEditingProfile);

$("#profileThemeSelect")?.addEventListener("change", event => {
  profileSettings().theme = event.target.value;
  saveProfileSettings();
});

$("#profileAnimationsToggle")?.addEventListener("change", event => {
  profileSettings().animations = event.target.checked;
  saveProfileSettings();
});

$("#enableNotificationsButton")?.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    showToast("Уведомления не поддерживаются этим браузером");
    return;
  }

  if (Notification.permission === "denied") {
    showToast("Разрешите уведомления в настройках браузера");
    updateNotificationStatus();
    return;
  }

  const permission = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();

  profileSettings().notifications = permission === "granted";
  saveProfileSettings();

  if (permission === "granted") {
    try {
      new Notification("FRAME", { body: "Уведомления включены." });
    } catch {}
    showToast("Уведомления включены");
  } else {
    showToast("Разрешение на уведомления не получено");
  }
});

$("#exportProfileButton")?.addEventListener("click", exportActiveProfile);
$("#importProfileButton")?.addEventListener("click", () => $("#importProfileInput")?.click());

$("#importProfileInput")?.addEventListener("change", event => {
  importActiveProfile(event.target.files?.[0]);
  event.target.value = "";
});

// Напоминания
$("#saveReminderButton")?.addEventListener("click", createReminder);

$("#remindersList")?.addEventListener("click", event => {
  const button = event.target.closest(".reminder-delete");
  if (!button) return;

  const item = button.closest("[data-reminder-id]");
  const id = item?.dataset.reminderId;

  profileSettings().reminders = getReminders().filter(reminder => reminder.id !== id);
  saveReminders();
  showToast("Напоминание удалено");
});

// FRAME GUIDE: отправка сообщений
$("#aiChatForm")?.addEventListener("submit", sendAiMessage);

// Нажатие на готовый вопрос
$("#guideSuggestions")?.addEventListener("click", event => {
  const button = event.target.closest("[data-guide-question]");
  if (!button) return;

  sendGuideMessage(button.dataset.guideQuestion);
});

// Очистка истории
$("#clearAiChatButton")?.addEventListener("click", () => {
  localStorage.removeItem(getAiStorageKey());
  loadAiChat();
  showToast("История чата очищена");
});

// Запуск
initializeProfiles();
loadCollection();
loadRecentRecommendations();
loadDiary();
renderAll();
renderDiary();
updateProfileUI();
applyProfileSettings();
renderAwards();
renderReminders();
scheduleReminderCheck();

if (!profiles.find(item => item.id === activeProfileId)?.name) {
  openProfilePage();
  showToast("Сначала укажите имя профиля");
}

// При новом запуске сайта выбираем новую страницу каталога.
loadMovies(true, true);
