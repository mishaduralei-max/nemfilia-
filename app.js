
(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const DB_NAME = "nemfil_music_database";
  const DB_VERSION = 1;
  const STORE = "tracks";

  const state = {
    tracks: [],
    currentTrack: null,
    currentUrl: null,
    favorites: new Set(),
    selected: new Set(),
    selectionMode: false,
    category: "all",
    version: "original",
    search: "",
    sort: "relevance",
    queue: [],
    repeat: 0,
    shuffle: false,
    profile: { name: "Слушатель" },
    history: []
  };

  const audio = $("#audioPlayer");
  let db;
  let toastTimer;

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function makeId() {
    return Date.now().toString(36) +
      Math.random().toString(36).slice(2, 9);
  }

  function notify(message) {
    const element = $("#toast");
    if (!element) return;

    element.textContent = message;
    element.classList.remove("hidden");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.add("hidden");
    }, 2600);
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains(STORE)) {
          database.createObjectStore(STORE, { keyPath: "id" });
        }
      };

      request.onsuccess = () => {
        db = request.result;
        resolve(db);
      };

      request.onerror = () => reject(request.error);
    });
  }

  function databaseRequest(mode, action) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      const request = action(store);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function saveTrack(track) {
    await databaseRequest("readwrite", store => store.put(track));
  }

  async function deleteTrackFromDB(id) {
    await databaseRequest("readwrite", store => store.delete(id));
  }

  async function loadTracks() {
    const records = await databaseRequest("readonly", store => store.getAll());

    state.tracks = records || [];
    state.tracks.sort((a, b) => b.addedAt - a.addedAt);

    renderAll();
  }

  function loadSettings() {
    try {
      const favorites = JSON.parse(
        localStorage.getItem("nemfil_favorites") || "[]"
      );

      state.favorites = new Set(favorites);

      state.profile = JSON.parse(
        localStorage.getItem("nemfil_profile") ||
        '{"name":"Слушатель"}'
      );

      state.history = JSON.parse(
        localStorage.getItem("nemfil_history") || "[]"
      );
    } catch {
      state.favorites = new Set();
      state.profile = { name: "Слушатель" };
      state.history = [];
    }
  }

  function saveSettings() {
    localStorage.setItem(
      "nemfil_favorites",
      JSON.stringify([...state.favorites])
    );

    localStorage.setItem(
      "nemfil_profile",
      JSON.stringify(state.profile)
    );

    localStorage.setItem(
      "nemfil_history",
      JSON.stringify(state.history)
    );
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "0:00";

    const minutes = Math.floor(seconds / 60);
    const remaining = Math.floor(seconds % 60);

    return `${minutes}:${String(remaining).padStart(2, "0")}`;
  }

  function getTrack(id) {
    return state.tracks.find(track => track.id === id);
  }

  function isRemix(track) {
    return /\b(remix|remaster|remastered|edit|mix|bootleg|мэшап|ремикс|ремастер)\b/i
      .test(`${track.title} ${track.artist}`);
  }

  function getFilteredTracks() {
    let tracks = [...state.tracks];

    if (state.category === "favorites") {
      tracks = tracks.filter(track => state.favorites.has(track.id));
    }

    if (state.category === "downloaded") {
      tracks = tracks.filter(track => track.blob);
    }

    if (state.version === "original") {
      tracks = tracks.filter(track => !isRemix(track));
    } else if (state.version === "remix") {
      tracks = tracks.filter(isRemix);
    }

    if (state.search.trim()) {
      const query = state.search.toLowerCase().replace(/ё/g, "е");

      tracks = tracks.filter(track => {
        const text = `${track.title} ${track.artist}`
          .toLowerCase()
          .replace(/ё/g, "е");

        return text.includes(query) ||
          query.split(/\s+/).every(word => text.includes(word));
      });
    }

    if (state.sort === "az") {
      tracks.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    }

    if (state.sort === "new") {
      tracks.sort((a, b) => b.addedAt - a.addedAt);
    }

    return tracks;
  }

  function coverHTML(track, className = "track-cover") {
    return `
      <div class="${className}">
        ♫
      </div>
    `;
  }

  function trackRow(track) {
    const favorite = state.favorites.has(track.id);
    const selected = state.selected.has(track.id);

    return `
      <div class="track-row" data-track-id="${escapeHTML(track.id)}">
        ${coverHTML(track)}

        <div class="track-info">
          <strong>${escapeHTML(track.title)}</strong>
          <span>${escapeHTML(track.artist || "Неизвестный исполнитель")}</span>
        </div>

        <button data-action="favorite"
          aria-label="Избранное"
          title="Избранное">
          ${favorite ? "♥" : "♡"}
        </button>

        ${
          state.selectionMode
            ? `<button data-action="select" aria-label="Выбрать">
                ${selected ? "☑" : "□"}
              </button>`
            : `<button data-action="delete-one"
                aria-label="Удалить песню"
                title="Удалить">⋯</button>`
        }

        <button data-action="play" aria-label="Воспроизвести">
          ▶
        </button>
      </div>
    `;
  }

  function renderList(element, tracks) {
    if (!element) return;

    element.innerHTML = tracks.map(trackRow).join("");
  }

  function renderAll() {
    const recent = [...state.tracks]
      .sort((a, b) => b.addedAt - a.addedAt)
      .slice(0, 5);

    renderList($("#recentTracks"), recent);

    const homeEmpty = $("#homeEmpty");
    if (homeEmpty) {
      homeEmpty.classList.toggle("hidden", state.tracks.length > 0);
    }

    const library = getFilteredTracks();

    renderList($("#libraryTracks"), library);

    const libraryEmpty = $("#libraryEmpty");
    if (libraryEmpty) {
      libraryEmpty.classList.toggle("hidden", library.length > 0);
    }

    renderList($("#searchResults"), getFilteredTracks());

    const searchMessage = $("#searchMessage");
    if (searchMessage) {
      searchMessage.classList.toggle(
        "hidden",
        Boolean(state.search.trim())
      );
    }

    const resultCount = $("#resultCount");
    if (resultCount) {
      resultCount.textContent = state.search
        ? `${getFilteredTracks().length} найдено`
        : "";
    }

    const count = $("#trackCount");
    if (count) {
      count.textContent = `${state.tracks.length} композиций`;
    }

    const name = $("#profileName");
    if (name) name.textContent = state.profile.name;

    const avatar = $("#profileAvatar");
    if (avatar) {
      avatar.textContent = (state.profile.name || "N")
        .trim()
        .charAt(0)
        .toUpperCase();
    }

    const deleteButton = $("#deleteSelected");
    if (deleteButton) {
      deleteButton.classList.toggle(
        "hidden",
        !state.selectionMode || state.selected.size === 0
      );

      deleteButton.textContent =
        `Удалить выбранные (${state.selected.size})`;
    }

    const selectButton = $("#selectTracks");
    if (selectButton) {
      selectButton.textContent =
        state.selectionMode ? "Отмена" : "Выбрать";
    }

    renderPlayer();
    renderMiniPlayer();
    renderQueue();
  }

  async function importFiles(files) {
    const list = [...files].filter(file => {
      return (file.type || "").startsWith("audio/") ||
        /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(file.name);
    });

    if (!list.length) {
      notify("Не найдено аудиофайлов");
      return;
    }

    let added = 0;

    for (const file of list) {
      try {
        const title = file.name.replace(/\.[^.]+$/, "");

        const track = {
          id: makeId(),
          title,
          artist: "Неизвестный исполнитель",
          blob: file,
          type: file.type || "audio/mpeg",
          size: file.size,
          addedAt: Date.now(),
          lyrics: ""
        };

        await saveTrack(track);
        state.tracks.unshift(track);
        added++;
      } catch (error) {
        console.error(error);
      }
    }

    renderAll();

    notify(
      added
        ? `Добавлено песен: ${added}`
        : "Не удалось добавить файлы"
    );
  }

  function openPage(page) {
    $$(".page").forEach(element => {
      element.classList.toggle(
        "active",
        element.id === `page-${page}`
      );
    });

    $$(".nav-button").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.page === page
      );
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setCurrentTrack(track) {
    if (!track) return;

    if (state.currentUrl) {
      URL.revokeObjectURL(state.currentUrl);
    }

    state.currentTrack = track;
    state.currentUrl = URL.createObjectURL(track.blob);

    audio.src = state.currentUrl;
    audio.load();

    state.queue = state.tracks.map(item => item.id);

    audio.play().then(() => {
      updatePlayButtons();
    }).catch(() => {
      notify("Нажми воспроизведение ещё раз");
    });

    $("#playerScreen")?.classList.remove("hidden");

    renderAll();
  }

  function playTrack(id) {
    const track = getTrack(id);
    if (!track) return;

    if (state.currentTrack?.id === id) {
      if (audio.paused) {
        audio.play().catch(() => notify("Не удалось запустить песню"));
      } else {
        audio.pause();
      }

      updatePlayButtons();
      return;
    }

    setCurrentTrack(track);
  }

  function updatePlayButtons() {
    const playing = !audio.paused;

    if ($("#miniPlay")) {
      $("#miniPlay").textContent = playing ? "Ⅱ" : "▶";
    }

    if ($("#mainPlayButton")) {
      $("#mainPlayButton").textContent = playing ? "Ⅱ" : "▶";
    }
  }

  function renderPlayer() {
    const track = state.currentTrack;
    if (!track) return;

    if ($("#playerTitle")) {
      $("#playerTitle").textContent = track.title;
    }

    if ($("#playerArtist")) {
      $("#playerArtist").textContent = track.artist;
    }

    if ($("#lyricsText")) {
      $("#lyricsText").value = track.lyrics || "";
    }

    if ($("#favoriteCurrent")) {
      $("#favoriteCurrent").textContent =
        state.favorites.has(track.id) ? "♥" : "♡";
    }

    updatePlayButtons();
  }

  function renderMiniPlayer() {
    const track = state.currentTrack;
    const mini = $("#miniPlayer");

    if (!mini) return;

    mini.classList.toggle("hidden", !track);

    if (!track) return;

    $("#miniTitle").textContent = track.title;
    $("#miniArtist").textContent = track.artist;
  }

  function renderQueue() {
    const list = $("#queueList");
    if (!list) return;

    if (!state.queue.length) {
      list.innerHTML = "<p>Очередь пока пуста</p>";
      return;
    }

    list.innerHTML = state.queue.map(id => {
      const track = getTrack(id);
      if (!track) return "";

      const current = state.currentTrack?.id === id;

      return `
        <div class="track-row" data-track-id="${escapeHTML(id)}">
          <div class="track-info">
            <strong>${current ? "▶ " : ""}${escapeHTML(track.title)}</strong>
            <span>${escapeHTML(track.artist)}</span>
          </div>
          <button data-action="play">▶</button>
        </div>
      `;
    }).join("");
  }

  function nextTrack() {
    if (!state.tracks.length) return;

    if (state.repeat === 1 && state.currentTrack) {
      audio.currentTime = 0;
      audio.play();
      return;
    }

    let index = state.tracks.findIndex(
      track => track.id === state.currentTrack?.id
    );

    if (state.shuffle) {
      index = Math.floor(Math.random() * state.tracks.length);
    } else {
      index++;

      if (index >= state.tracks.length) {
        if (state.repeat === 2) index = 0;
        else {
          audio.pause();
          audio.currentTime = 0;
          return;
        }
      }
    }

    setCurrentTrack(state.tracks[index]);
  }

  function previousTrack() {
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }

    let index = state.tracks.findIndex(
      track => track.id === state.currentTrack?.id
    );

    index--;

    if (index < 0) index = state.tracks.length - 1;

    if (state.tracks[index]) {
      setCurrentTrack(state.tracks[index]);
    }
  }

  async function removeTrack(id) {
    const track = getTrack(id);
    if (!track) return;

    const confirmed = confirm(
      `Удалить песню «${track.title}» из медиатеки?`
    );

    if (!confirmed) return;

    await deleteTrackFromDB(id);

    state.tracks = state.tracks.filter(item => item.id !== id);
    state.favorites.delete(id);
    state.selected.delete(id);
    state.queue = state.queue.filter(item => item !== id);

    if (state.currentTrack?.id === id) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();

      if (state.currentUrl) URL.revokeObjectURL(state.currentUrl);

      state.currentUrl = null;
      state.currentTrack = null;
      $("#playerScreen")?.classList.add("hidden");
    }

    saveSettings();
    renderAll();
    notify("Песня удалена");
  }

  async function deleteSelected() {
    const ids = [...state.selected];

    if (!ids.length) return;

    if (!confirm(`Удалить выбранные песни (${ids.length})?`)) {
      return;
    }

    for (const id of ids) {
      await deleteTrackFromDB(id);

      if (state.currentTrack?.id === id) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();

        if (state.currentUrl) URL.revokeObjectURL(state.currentUrl);

        state.currentUrl = null;
        state.currentTrack = null;
        $("#playerScreen")?.classList.add("hidden");
      }
    }

    state.tracks = state.tracks.filter(
      track => !state.selected.has(track.id)
    );

    state.selected.clear();
    state.selectionMode = false;

    state.favorites = new Set(
      [...state.favorites].filter(id => !ids.includes(id))
    );

    state.queue = state.queue.filter(id => !ids.includes(id));

    saveSettings();
    renderAll();
    notify("Выбранные песни удалены");
  }

  function toggleFavorite(id) {
    if (state.favorites.has(id)) {
      state.favorites.delete(id);
    } else {
      state.favorites.add(id);
    }

    saveSettings();
    renderAll();
  }

  function showQueue() {
    $("#queuePanel")?.classList.remove("hidden");
    renderQueue();
  }

  function closeQueue() {
    $("#queuePanel")?.classList.add("hidden");
  }

  function saveLyrics() {
    if (!state.currentTrack) return;

    state.currentTrack.lyrics = $("#lyricsText")?.value || "";

    saveTrack(state.currentTrack)
      .then(() => notify("Текст сохранён"))
      .catch(() => notify("Не удалось сохранить текст"));
  }

  function editTrack() {
    const track = state.currentTrack;
    if (!track) return;

    const title = prompt("Название песни:", track.title);
    if (title === null) return;

    const artist = prompt("Исполнитель:", track.artist);
    if (artist === null) return;

    track.title = title.trim() || track.title;
    track.artist = artist.trim() || track.artist;

    saveTrack(track).then(() => {
      renderAll();
      notify("Информация обновлена");
    });
  }

  function editProfile() {
    const name = prompt("Как тебя называть?", state.profile.name);

    if (name === null) return;

    state.profile.name = name.trim() || "Слушатель";
    saveSettings();
    renderAll();
  }

  function addSearchHistory(query) {
    const value = query.trim();
    if (!value) return;

    state.history = [
      value,
      ...state.history.filter(item => item !== value)
    ].slice(0, 15);

    saveSettings();
  }

  // Клики по основным элементам
  document.addEventListener("click", async event => {
    const actionButton = event.target.closest("[data-action]");
    const navButton = event.target.closest("[data-page]");
    const goButton = event.target.closest("[data-go]");

    if (navButton) {
      openPage(navButton.dataset.page);
      return;
    }

    if (goButton) {
      openPage(goButton.dataset.go);
      return;
    }

    if (actionButton) {
      const action = actionButton.dataset.action;
      const row = actionButton.closest("[data-track-id]");
      const id = row?.dataset.trackId;

      if (action === "add-files") {
        $("#audioFileInput")?.click();
        return;
      }

      if (action === "play" && id) {
        playTrack(id);
        return;
      }

      if (action === "favorite" && id) {
        toggleFavorite(id);
        return;
      }

      if (action === "delete-one" && id) {
        removeTrack(id);
        return;
      }

      if (action === "select" && id) {
        if (state.selected.has(id)) {
          state.selected.delete(id);
        } else {
          state.selected.add(id);
        }

        renderAll();
        return;
      }
    }

    const versionButton = event.target.closest("[data-version]");
    if (versionButton) {
      state.version = versionButton.dataset.version;

      $$("#versionFilters button").forEach(button => {
        button.classList.toggle(
          "selected",
          button === versionButton
        );
      });

      renderAll();
      return;
    }

    const categoryButton = event.target.closest("[data-category]");
    if (categoryButton) {
      state.category = categoryButton.dataset.category;

      $$("#libraryFilters button").forEach(button => {
        button.classList.toggle(
          "active",
          button === categoryButton
        );
      });

      renderAll();
    }
  });

  // Импорт аудио
  $("#audioFileInput")?.addEventListener("change", async event => {
    await importFiles(event.target.files);
    event.target.value = "";
  });

  // Поиск
  $("#searchInput")?.addEventListener("input", event => {
    state.search = event.target.value;
    renderAll();
  });

  $("#searchInput")?.addEventListener("change", event => {
    addSearchHistory(event.target.value);
  });

  $("#clearSearch")?.addEventListener("click", () => {
    $("#searchInput").value = "";
    state.search = "";
    renderAll();
  });

  $("#sortSelect")?.addEventListener("change", event => {
    state.sort = event.target.value;
    renderAll();
  });

  $("#downloadableOnly")?.addEventListener("change", () => {
    notify("Локальные песни уже сохранены на устройстве");
  });

  // Медиатека
  $("#selectTracks")?.addEventListener("click", () => {
    state.selectionMode = !state.selectionMode;
    state.selected.clear();
    renderAll();
  });

  $("#deleteSelected")?.addEventListener("click", deleteSelected);

  // Профиль
  $("#editProfile")?.addEventListener("click", editProfile);

  $("#clearHistory")?.addEventListener("click", () => {
    state.history = [];
    saveSettings();
    notify("История поиска очищена");
  });

  // Очередь
  $("#openQueue")?.addEventListener("click", showQueue);
  $("#playerQueue")?.addEventListener("click", showQueue);
  $("#closeQueue")?.addEventListener("click", closeQueue);

  // Плеер
  $("#closePlayer")?.addEventListener("click", () => {
    $("#playerScreen")?.classList.add("hidden");
  });

  $("#mainPlayButton")?.addEventListener("click", () => {
    if (!state.currentTrack) return;

    if (audio.paused) audio.play();
    else audio.pause();

    updatePlayButtons();
  });

  $("#miniPlay")?.addEventListener("click", () => {
    if (!state.currentTrack) return;

    if (audio.paused) audio.play();
    else audio.pause();

    updatePlayButtons();
  });

  $("#miniPrevious")?.addEventListener("click", previousTrack);
  $("#miniNext")?.addEventListener("click", nextTrack);
  $("#previousButton")?.addEventListener("click", previousTrack);
  $("#nextButton")?.addEventListener("click", nextTrack);

  $("#hideMini")?.addEventListener("click", () => {
    $("#miniPlayer")?.classList.add("hidden");
  });

  $("#miniPlayer")?.addEventListener("click", event => {
    if (event.target.closest("button")) return;

    $("#playerScreen")?.classList.remove("hidden");
  });

  $("#shuffleButton")?.addEventListener("click", () => {
    state.shuffle = !state.shuffle;
    $("#shuffleButton").style.color =
      state.shuffle ? "var(--accent)" : "";
    notify(state.shuffle ? "Перемешивание включено" : "Перемешивание выключено");
  });

  $("#repeatButton")?.addEventListener("click", () => {
    state.repeat = (state.repeat + 1) % 3;

    $("#repeatButton").textContent =
      state.repeat === 1 ? "↻¹" : "↻";

    $("#repeatButton").style.color =
      state.repeat ? "var(--accent)" : "";

    notify(
      ["Повтор выключен", "Повтор одной песни", "Повтор всей очереди"][state.repeat]
    );
  });

  $("#favoriteCurrent")?.addEventListener("click", () => {
    if (state.currentTrack) {
      toggleFavorite(state.currentTrack.id);
    }
  });

  $("#lyricsButton")?.addEventListener("click", () => {
    $("#lyricsPanel")?.classList.toggle("hidden");
  });

  $("#saveLyrics")?.addEventListener("click", saveLyrics);
  $("#editTrack")?.addEventListener("click", editTrack);

  // Прогресс и время
  audio.addEventListener("timeupdate", () => {
    const progress = $("#progressBar");

    if (progress && Number.isFinite(audio.duration) && audio.duration > 0) {
      progress.value = String(
        Math.round((audio.currentTime / audio.duration) * 1000)
      );
    }

    if ($("#currentTime")) {
      $("#currentTime").textContent = formatTime(audio.currentTime);
    }

    if ($("#duration")) {
      $("#duration").textContent = formatTime(audio.duration);
    }
  });

  $("#progressBar")?.addEventListener("input", event => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;

    audio.currentTime =
      (Number(event.target.value) / 1000) * audio.duration;
  });

  audio.addEventListener("play", updatePlayButtons);
  audio.addEventListener("pause", updatePlayButtons);
  audio.addEventListener("ended", nextTrack);

  audio.addEventListener("error", () => {
    notify("Этот аудиоформат не удалось воспроизвести");
  });

  // Запуск
  async function start() {
    loadSettings();

    try {
      await openDatabase();
      await loadTracks();
      notify("NEMFIL MUSIC готов");
    } catch (error) {
      console.error(error);
      notify("Ошибка хранилища. Открой приложение в Safari");
    }

    renderAll();
  }

  start();

})();

