
(() => {
  "use strict";

  const CONFIG = window.NEMFIL_CONFIG || {};
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const state = {
    tracks: [],
    currentTrackId: null,
    queue: [],
    selected: new Set(),
    selectionMode: false,
    category: "all",
    version: "original",
    searchPage: 0,
    searchResults: [],
    repeat: 0,
    shuffle: false,
    isPlaying: false,
    objectUrl: null,
    searchTimer: null
  };

  const audio = $("#audioPlayer");
  const DB_NAME = "nemfil_music_database";
  const DB_VERSION = 1;
  let db;

  // -----------------------------
  // DATABASE
  // -----------------------------

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains("tracks")) {
          database.createObjectStore("tracks", { keyPath: "id" });
        }
      };

      request.onsuccess = () => {
        db = request.result;
        resolve(db);
      };

      request.onerror = () => reject(request.error);
    });
  }

  function databaseRequest(mode, action, value) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("tracks", mode);
      const store = transaction.objectStore("tracks");
      const request = store[action](value);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function saveTrack(track) {
    await databaseRequest("readwrite", "put", track);
  }

  async function removeTrack(id) {
    await databaseRequest("readwrite", "delete", id);
  }

  async function loadTracks() {
    state.tracks = await databaseRequest("readonly", "getAll");
    state.tracks.sort((a, b) => b.addedAt - a.addedAt);
  }

  // -----------------------------
  // HELPERS
  // -----------------------------

  function makeId() {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now() + "_" + Math.random().toString(36).slice(2);
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "0:00";

    const minutes = Math.floor(seconds / 60);
    const rest = Math.floor(seconds % 60);

    return `${minutes}:${String(rest).padStart(2, "0")}`;
  }

  function getCurrentTrack() {
    return state.tracks.find(track => track.id === state.currentTrackId);
  }

  function getTrack(id) {
    return state.tracks.find(track => track.id === id);
  }

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function showToast(message) {
    const toast = $("#toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.remove("hidden");

    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => {
      toast.classList.add("hidden");
    }, 2500);
  }

  function getArtwork(track) {
    return track.artwork || "";
  }

  function artworkHTML(track, className = "track-cover") {
    const artwork = getArtwork(track);

    if (artwork) {
      return `<div class="${className}">
        <img src="${escapeHTML(artwork)}" alt="" onerror="this.parentElement.textContent='♫'">
      </div>`;
    }

    return `<div class="${className}">♫</div>`;
  }

  // -----------------------------
  // IMPORT MUSIC
  // -----------------------------

  function getNameFromFile(filename) {
    return filename.replace(/\.[^/.]+$/, "");
  }

  function parseFilename(filename) {
    const clean = getNameFromFile(filename);
    const parts = clean.split(" - ");

    if (parts.length >= 2) {
      return {
        artist: parts[0].trim(),
        title: parts.slice(1).join(" - ").trim()
      };
    }

    return {
      artist: "Неизвестный исполнитель",
      title: clean
    };
  }

  async function importFiles(files) {
    const audioFiles = [...files].filter(file =>
      file.type.startsWith("audio/") ||
      /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(file.name)
    );

    if (!audioFiles.length) {
      showToast("Не найдено аудиофайлов");
      return;
    }

    let imported = 0;

    for (const file of audioFiles) {
      const metadata = parseFilename(file.name);

      const track = {
        id: makeId(),
        title: metadata.title,
        artist: metadata.artist,
        album: "",
        artwork: "",
        lyrics: "",
        duration: 0,
        favorite: false,
        downloaded: true,
        filename: file.name,
        blob: file,
        addedAt: Date.now(),
        source: "local"
      };

      try {
        await saveTrack(track);
        state.tracks.unshift(track);
        imported++;
      } catch (error) {
        console.error("Import error:", error);
      }
    }

    renderAll();
    showToast(`Добавлено песен: ${imported}`);
  }

  // -----------------------------
  // TRACK LISTS
  // -----------------------------

  function createTrackRow(track) {
    const row = document.createElement("div");
    row.className = "track-row";
    row.dataset.trackId = track.id;

    const selected = state.selected.has(track.id);

    row.innerHTML = `
      ${artworkHTML(track)}
      <div class="track-info">
        <strong>${escapeHTML(track.title)}</strong>
        <span>${escapeHTML(track.artist)}</span>
      </div>
      ${state.selectionMode
        ? `<button data-action="select" aria-label="Выбрать">${selected ? "☑" : "☐"}</button>`
        : `<button data-action="favorite" aria-label="Избранное">${track.favorite ? "♥" : "♡"}</button>
           <button data-action="play" aria-label="Воспроизвести">▶</button>`
      }
    `;

    return row;
  }

  function renderTrackList(container, tracks) {
    if (!container) return;

    container.replaceChildren();

    tracks.forEach(track => {
      container.appendChild(createTrackRow(track));
    });
  }

  function renderHome() {
    const recent = $("#recentTracks");
    if (!recent) return;

    renderTrackList(recent, state.tracks.slice(0, 5));

    const empty = $("#homeEmpty");
    if (empty) {
      empty.classList.toggle("hidden", state.tracks.length > 0);
    }
  }

  function renderLibrary() {
    let tracks = [...state.tracks];

    if (state.category === "favorites") {
      tracks = tracks.filter(track => track.favorite);
    }

    if (state.category === "downloaded") {
      tracks = tracks.filter(track => track.downloaded);
    }

    renderTrackList($("#libraryTracks"), tracks);

    const empty = $("#libraryEmpty");
    if (empty) {
      empty.classList.toggle("hidden", tracks.length > 0);
    }

    const deleteButton = $("#deleteSelected");
    if (deleteButton) {
      deleteButton.classList.toggle(
        "hidden",
        !state.selectionMode || state.selected.size === 0
      );
    }
  }

  function renderAll() {
    renderHome();
    renderLibrary();
    renderSearch();
    renderMiniPlayer();
    renderPlayer();
  }

  // -----------------------------
  // LOCAL SEARCH
  // -----------------------------

  function matchesVersion(track) {
    const text = normalize(track.title + " " + track.album);

    const isRemix = /\b(remix|remixed|bootleg|edit|rework|mashup)\b/.test(text);

    if (state.version === "original") return !isRemix;
    if (state.version === "remix") return isRemix;

    return true;
  }

  function searchLocal(query) {
    const normalizedQuery = normalize(query);

    let results = state.tracks.filter(track => {
      const combined = normalize(
        `${track.title} ${track.artist} ${track.album}`
      );

      return (!normalizedQuery || combined.includes(normalizedQuery))
        && matchesVersion(track);
    });

    const sort = $("#sortSelect")?.value || "relevance";

    if (sort === "az") {
      results.sort((a, b) => a.title.localeCompare(b.title));
    }

    if (sort === "date") {
      results.sort((a, b) => b.addedAt - a.addedAt);
    }

    return results;
  }

  function renderSearch() {
    const query = $("#searchInput")?.value || "";
    const results = searchLocal(query);

    renderTrackList($("#searchResults"), results);

    const count = $("#resultCount");
    if (count) count.textContent = `${results.length} треков`;

    const message = $("#searchMessage");
    if (message) {
      message.classList.toggle("hidden", results.length > 0);
      if (!results.length) {
        message.textContent = query
          ? "В твоей библиотеке ничего не найдено"
          : "Добавь музыку, чтобы искать её здесь";
      }
    }

    const loadMore = $("#loadMore");
    if (loadMore) loadMore.classList.add("hidden");
  }

  // -----------------------------
  // INTERNET SEARCH
  // -----------------------------

  async function searchInternet(query) {
    const endpoint = CONFIG.searchEndpoint;

    if (!endpoint) {
      showToast("Интернет-каталог пока не подключён");
      return;
    }

    const message = $("#searchMessage");
    if (message) {
      message.textContent = "Ищем музыку...";
      message.classList.remove("hidden");
    }

    try {
      const url = new URL(endpoint, location.href);
      url.searchParams.set("q", query);

      const response = await fetch(url.toString());

      if (!response.ok) {
        throw new Error("Ошибка сервера поиска");
      }

      const data = await response.json();

      state.searchResults = Array.isArray(data.results)
        ? data.results
        : [];

      showToast(`Найдено результатов: ${state.searchResults.length}`);
    } catch (error) {
      console.error(error);
      showToast("Не удалось выполнить интернет-поиск");
    }
  }

  // -----------------------------
  // PLAYER
  // -----------------------------

  function releaseObjectURL() {
    if (state.objectUrl) {
      URL.revokeObjectURL(state.objectUrl);
      state.objectUrl = null;
    }
  }

  async function playTrack(id) {
    const track = getTrack(id);
    if (!track || !audio) return;

    if (!track.blob) {
      showToast("Файл этой песни недоступен");
      return;
    }

    releaseObjectURL();

    state.objectUrl = URL.createObjectURL(track.blob);
    audio.src = state.objectUrl;
    state.currentTrackId = id;

    try {
      await audio.play();
      state.isPlaying = true;
    } catch (error) {
      state.isPlaying = false;
      showToast("Не удалось воспроизвести этот файл");
    }

    renderAll();
  }

  function togglePlay() {
    if (!audio) return;

    if (!state.currentTrackId) {
      const first = state.tracks[0];
      if (first) playTrack(first.id);
      return;
    }

    if (audio.paused) {
      audio.play().then(() => {
        state.isPlaying = true;
        renderPlayer();
        renderMiniPlayer();
      }).catch(() => showToast("Не удалось начать воспроизведение"));
    } else {
      audio.pause();
      state.isPlaying = false;
      renderPlayer();
      renderMiniPlayer();
    }
  }

  function getNextTrack() {
    if (!state.tracks.length) return null;

    const currentIndex = state.tracks.findIndex(
      track => track.id === state.currentTrackId
    );

    if (state.shuffle) {
      const choices = state.tracks.filter(
        track => track.id !== state.currentTrackId
      );

      return choices[Math.floor(Math.random() * choices.length)]
        || state.tracks[0];
    }

    const nextIndex = currentIndex + 1;

    if (nextIndex >= state.tracks.length) {
      return state.repeat === 2 ? state.tracks[0] : null;
    }

    return state.tracks[nextIndex];
  }

  function nextTrack() {
    const next = getNextTrack();

    if (next) {
      playTrack(next.id);
    } else if (state.repeat === 1 && getCurrentTrack()) {
      audio.currentTime = 0;
      audio.play();
    } else {
      audio.pause();
      state.isPlaying = false;
      renderAll();
    }
  }

  function previousTrack() {
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }

    const index = state.tracks.findIndex(
      track => track.id === state.currentTrackId
    );

    const previous = state.tracks[index - 1];

    if (previous) playTrack(previous.id);
  }

  function renderPlayer() {
    const track = getCurrentTrack();
    if (!track) return;

    const screen = $("#playerScreen");
    if (screen) screen.classList.remove("hidden");

    const title = $(".player-song-info h2");
    const artist = $(".player-song-info p");

    if (title) title.textContent = track.title;
    if (artist) artist.textContent = track.artist;

    const cover = $(".player-cover");
    if (cover) {
      cover.innerHTML = track.artwork
        ? `<img src="${escapeHTML(track.artwork)}" alt="">`
        : "♫";
    }

    const playButton = $(".main-play-button");
    if (playButton) {
      playButton.textContent = audio?.paused ? "▶" : "Ⅱ";
    }

    const lyrics = $(".lyrics-panel");
    if (lyrics) {
      lyrics.textContent = track.lyrics || "Текст песни пока не добавлен";
    }

    updateProgress();
  }

  function renderMiniPlayer() {
    const mini = $("#miniPlayer");
    const track = getCurrentTrack();

    if (!mini) return;

    mini.classList.toggle("hidden", !track);

    if (!track) return;

    const title = $(".mini-info strong", mini);
    const artist = $(".mini-info span", mini);
    const cover = $(".mini-cover", mini);
    const playButton = $("button[data-action='mini-play']", mini);

    if (title) title.textContent = track.title;
    if (artist) artist.textContent = track.artist;

    if (cover) {
      cover.innerHTML = track.artwork
        ? `<img src="${escapeHTML(track.artwork)}" alt="">`
        : "♫";
    }

    if (playButton) {
      playButton.textContent = audio?.paused ? "▶" : "Ⅱ";
    }
  }

  function updateProgress() {
    if (!audio) return;

    const bar = $("#progressBar");
    const currentTime = $(".time-labels span:first-child");
    const duration = $(".time-labels span:last-child");

    if (bar && Number.isFinite(audio.duration) && audio.duration > 0) {
      bar.style.width = `${audio.currentTime / audio.duration * 100}%`;
    }

    if (currentTime) currentTime.textContent = formatTime(audio.currentTime);
    if (duration) duration.textContent = formatTime(audio.duration);
  }

  // -----------------------------
  // FAVORITES AND DELETION
  // -----------------------------

  async function toggleFavorite(id) {
    const track = getTrack(id);
    if (!track) return;

    track.favorite = !track.favorite;
    await saveTrack(track);

    renderAll();
    showToast(track.favorite ? "Добавлено в избранное" : "Удалено из избранного");
  }

  async function deleteSelected() {
    if (!state.selected.size) return;

    const ids = [...state.selected];

    for (const id of ids) {
      if (id === state.currentTrackId) {
        audio.pause();
        audio.removeAttribute("src");
        state.currentTrackId = null;
        state.isPlaying = false;
        releaseObjectURL();
      }

      await removeTrack(id);
    }

    state.tracks = state.tracks.filter(track => !state.selected.has(track.id));
    state.selected.clear();
    state.selectionMode = false;

    renderAll();
    showToast(`Удалено песен: ${ids.length}`);
  }

  // -----------------------------
  // EDIT TRACK
  // -----------------------------

  async function editTrack() {
    const track = getCurrentTrack();
    if (!track) return;

    const title = prompt("Название песни:", track.title);
    if (title === null) return;

    const artist = prompt("Исполнитель:", track.artist);
    if (artist === null) return;

    track.title = title.trim() || track.title;
    track.artist = artist.trim() || track.artist;

    await saveTrack(track);
    renderAll();
    showToast("Информация обновлена");
  }

  async function editLyrics() {
    const track = getCurrentTrack();
    if (!track) return;

    const lyrics = prompt("Добавь текст песни:", track.lyrics || "");
    if (lyrics === null) return;

    track.lyrics = lyrics;
    await saveTrack(track);

    renderPlayer();
    showToast("Текст сохранён");
  }

  // -----------------------------
  // NAVIGATION
  // -----------------------------

  function showPage(pageName) {
    $$(".page").forEach(page => page.classList.remove("active"));

    const page = $(`#page-${pageName}`);
    if (page) page.classList.add("active");

    $$(".nav-button").forEach(button => {
      const target = button.dataset.page;
      button.classList.toggle("active", target === pageName);
    });

    if (pageName === "home") renderHome();
    if (pageName === "library") renderLibrary();
    if (pageName === "search") renderSearch();
  }

  // -----------------------------
  // QUEUE
  // -----------------------------

  function renderQueue() {
    const panel = $("#queuePanel");
    if (!panel) return;

    panel.classList.remove("hidden");

    const list = $(".queue-list", panel);
    if (!list) return;

    list.replaceChildren();

    const queue = state.queue.length
      ? state.queue
      : state.tracks.map(track => track.id);

    queue.forEach(id => {
      const track = getTrack(id);
      if (!track) return;

      list.appendChild(createTrackRow(track));
    });
  }

  // -----------------------------
  // PROFILE
  // -----------------------------

  function loadProfile() {
    let profile = {};

    try {
      profile = JSON.parse(localStorage.getItem(
        CONFIG.library?.profileKey || "nemfil_profile"
      ) || "{}");
    } catch {}

    const name = profile.name || "Мой профиль";
    const title = $(".profile-details h2");
    const subtitle = $(".profile-details p");

    if (title) title.textContent = name;
    if (subtitle) subtitle.textContent = `Треков в библиотеке: ${state.tracks.length}`;
  }

  function editProfile() {
    const key = CONFIG.library?.profileKey || "nemfil_profile";

    let profile = {};
    try {
      profile = JSON.parse(localStorage.getItem(key) || "{}");
    } catch {}

    const name = prompt("Имя профиля:", profile.name || "Мой профиль");
    if (name === null) return;

    profile.name = name.trim() || "Мой профиль";
    localStorage.setItem(key, JSON.stringify(profile));

    loadProfile();
    showToast("Профиль обновлён");
  }

  // -----------------------------
  // EVENT HANDLERS
  // -----------------------------

  document.addEventListener("click", async event => {
    const actionButton = event.target.closest("[data-action]");

    if (actionButton) {
      const action = actionButton.dataset.action;
      const row = actionButton.closest("[data-track-id]");
      const id = row?.dataset.trackId;

      if (action === "play" && id) playTrack(id);
      if (action === "favorite" && id) toggleFavorite(id);

      if (action === "select" && id) {
        if (state.selected.has(id)) {
          state.selected.delete(id);
        } else {
          state.selected.add(id);
        }
        renderLibrary();
        renderSearch();
      }

      if (action === "mini-play") togglePlay();
      if (action === "next") nextTrack();
      if (action === "previous") previousTrack();
      if (action === "shuffle") {
        state.shuffle = !state.shuffle;
        actionButton.classList.toggle("active", state.shuffle);
        showToast(state.shuffle ? "Перемешивание включено" : "Перемешивание выключено");
      }

      if (action === "repeat") {
        state.repeat = (state.repeat + 1) % 3;
        actionButton.textContent = ["↻", "↻¹", "↻∞"][state.repeat];
        showToast(["Повтор выключен", "Повтор песни", "Повтор списка"][state.repeat]);
      }

      if (action === "close-player") {
        $("#playerScreen")?.classList.add("hidden");
      }

      if (action === "open-player") {
        if (getCurrentTrack()) renderPlayer();
      }

      if (action === "lyrics") {
        $(".lyrics-panel")?.classList.toggle("hidden");
      }

      if (action === "edit-lyrics") editLyrics();
      if (action === "edit-track") editTrack();
      if (action === "queue") renderQueue();

      if (action === "close-queue") {
        $("#queuePanel")?.classList.add("hidden");
      }

      return;
    }

    const navButton = event.target.closest(".nav-button");

    if (navButton) {
      const page = navButton.dataset.page;
      const fallbackPages = ["home", "search", "library", "profile"];
      const index = $$(".nav-button").indexOf(navButton);

      showPage(page || fallbackPages[index]);
      return;
    }

    const category = event.target.closest(".category");

    if (category) {
      $$(".category").forEach(item => item.classList.remove("active"));
      category.classList.add("active");

      const text = normalize(category.textContent);

      state.category = text.includes("избран")
        ? "favorites"
        : text.includes("скачан")
          ? "downloaded"
          : "all";

      renderLibrary();
      return;
    }

    const versionButton = event.target.closest(
      "#versionFilters button, .segmented-control button"
    );

    if (versionButton && versionButton.closest("#versionFilters")) {
      $$("#versionFilters button").forEach(button =>
        button.classList.remove("selected")
      );

      versionButton.classList.add("selected");

      const text = normalize(versionButton.textContent);

      state.version = text.includes("ремикс") && !text.includes("без")
        ? "remix"
        : text.includes("все")
          ? "all"
          : "original";

      renderSearch();
      return;
    }

    const row = event.target.closest(".track-row");

    if (row && !event.target.closest("button")) {
      const id = row.dataset.trackId;
      if (id) playTrack(id);
    }
  });

  // Import buttons
  $("#audioFileInput")?.addEventListener("change", async event => {
    await importFiles(event.target.files);
    event.target.value = "";
  });

  $$("button").forEach(button => {
    const text = normalize(button.textContent);

    if (
      text.includes("добавить музыку") ||
      text.includes("добавить песни") ||
      text === "добавить"
    ) {
      button.addEventListener("click", () => $("#audioFileInput")?.click());
    }
  });

  // Selection mode
  $("#selectTracks")?.addEventListener("click", () => {
    state.selectionMode = !state.selectionMode;
    state.selected.clear();
    renderLibrary();
    renderSearch();
    showToast(state.selectionMode ? "Выбери песни для удаления" : "Выбор отменён");
  });

  $("#deleteSelected")?.addEventListener("click", deleteSelected);

  // Search
  $("#searchInput")?.addEventListener("input", () => {
    renderSearch();

    clearTimeout(state.searchTimer);

    const query = $("#searchInput").value.trim();

    if (query.length >= 2) {
      state.searchTimer = setTimeout(() => {
        searchInternet(query);
      }, 700);
    }
  });

  $("#clearSearch")?.addEventListener("click", () => {
    const input = $("#searchInput");
    if (input) {
      input.value = "";
      renderSearch();
      input.focus();
    }
  });

  $("#sortSelect")?.addEventListener("change", renderSearch);
  $("#downloadableOnly")?.addEventListener("change", renderSearch);

  $("#loadMore")?.addEventListener("click", () => {
    showToast("Дополнительная загрузка появится после подключения каталога");
  });

  // Mini-player and full player
  $("#miniPlayer")?.addEventListener("click", event => {
    if (event.target.closest("button")) return;
    if (getCurrentTrack()) renderPlayer();
  });

  // Progress bar seeking
  $(".progress-container")?.addEventListener("click", event => {
    if (!audio || !Number.isFinite(audio.duration)) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));

    audio.currentTime = percent * audio.duration;
  });

  audio?.addEventListener("timeupdate", updateProgress);

  audio?.addEventListener("play", () => {
    state.isPlaying = true;
    renderMiniPlayer();
    renderPlayer();
  });

  audio?.addEventListener("pause", () => {
    state.isPlaying = false;
    renderMiniPlayer();
    renderPlayer();
  });

  audio?.addEventListener("ended", () => {
    if (state.repeat === 1) {
      audio.currentTime = 0;
      audio.play();
    } else {
      nextTrack();
    }
  });

  audio?.addEventListener("loadedmetadata", updateProgress);

  // Profile
  $$(".setting-item").forEach(item => {
    if (normalize(item.textContent).includes("изменить профиль")) {
      item.addEventListener("click", editProfile);
    }
  });

  // Player controls fallback by title / accessible label
  function wirePlayerButton(selector, action) {
    const button = $(selector);
    if (button) button.addEventListener("click", action);
  }

  wirePlayerButton(".main-play-button", togglePlay);

  // -----------------------------
  // STARTUP
  // -----------------------------

  async function init() {
    if (!audio) {
      console.error("NEMFIL MUSIC: audio element not found");
      return;
    }

    try {
      await openDatabase();
      await loadTracks();
    } catch (error) {
      console.error("Database error:", error);
      showToast("Не удалось открыть музыкальную библиотеку");
    }

    renderAll();
    loadProfile();

    const volume = CONFIG.player?.defaultVolume ?? 0.8;
    audio.volume = Math.max(0, Math.min(1, volume));

    console.log("NEMFIL MUSIC 2.0 started");
  }

  init();

})();
