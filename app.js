
(() => {
  "use strict";

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];

  const DB_NAME = "nemfil_music_database";
  const DB_VERSION = 1;
  const STORE = "tracks";
  const AUDIUS_API = window.NEMFIL_CONFIG?.searchEndpoint || "https://discoveryprovider.audius.co/v1";

  const state = {
    tracks: [],
    onlineTracks: [],
    onlineStatus: "",
    onlineRequest: 0,
    currentTrack: null,
    currentUrl: null,
    favorites: new Set(),
    selected: new Set(),
    selectionMode: false,
    category: "all",
    version: "original",
    search: "",
    searchPageSize: 20,
    sort: "relevance",
    queue: [],
    repeat: 0,
    shuffle: false,
    profile: { name: "Слушатель" },
    history: []
  };

  const audio = $("#audioPlayer");
  const progressBar = $("#progressBar");

  let db;
  let toastTimer;
  let isSeeking = false;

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
      const request = action(transaction.objectStore(STORE));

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
    state.tracks = await databaseRequest(
      "readonly",
      store => store.getAll()
    ) || [];

    state.tracks.sort((a, b) => b.addedAt - a.addedAt);
    renderAll();
  }

  function loadSettings() {
    try {
      state.favorites = new Set(
        JSON.parse(localStorage.getItem("nemfil_favorites") || "[]")
      );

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

    return `${Math.floor(seconds / 60)}:${String(
      Math.floor(seconds % 60)
    ).padStart(2, "0")}`;
  }

  function getTrack(id) {
    return state.tracks.find(track => track.id === id) ||
      state.onlineTracks.find(track => track.id === id);
  }

  async function searchAudius(query) {
    const requestId = ++state.onlineRequest;
    const cleanQuery = query.trim();

    if (cleanQuery.length < 2) {
      state.onlineTracks = [];
      state.onlineStatus = "";
      renderOnlineResults();
      return;
    }

    state.onlineStatus = "Ищем треки и профили исполнителей…";
    renderOnlineResults();

    const mapRemoteTrack = item => ({
      id: "audius:" + item.id,
      sourceId: item.id,
      title: item.title,
      artist: item.user?.name || "Неизвестный исполнитель",
      artwork: item.artwork?.["150x150"] || item.artwork?.["480x480"] || "",
      duration: item.duration || 0,
      isRemote: true,
      permalink: item.permalink || ""
    });

    try {
      const trackParams = new URLSearchParams({
        query: cleanQuery,
        limit: "20",
        sort_method: "relevant"
      });
      const userParams = new URLSearchParams({
        query: cleanQuery,
        limit: "10",
        sort_method: "relevant"
      });

      const [trackResult, userResult] = await Promise.allSettled([
        fetch(AUDIUS_API + "/tracks/search?" + trackParams)
          .then(response => {
            if (!response.ok) throw new Error("Tracks HTTP " + response.status);
            return response.json();
          }),
        fetch(AUDIUS_API + "/users/search?" + userParams)
          .then(response => {
            if (!response.ok) throw new Error("Users HTTP " + response.status);
            return response.json();
          })
      ]);

      if (requestId !== state.onlineRequest) return;
      if (trackResult.status === "rejected" && userResult.status === "rejected") {
        throw trackResult.reason || userResult.reason;
      }

      const generalTracks = trackResult.status === "fulfilled"
        ? (trackResult.value.data || [])
            .filter(item => item && item.id && item.title)
            .map(mapRemoteTrack)
        : [];

      let artistTracks = [];
      let artistNames = [];

      if (userResult.status === "fulfilled") {
        const firstTerm = normalizeText(cleanQuery).split(/\s+/)[0] || "";
        const matchingUsers = (userResult.value.data || [])
          .filter(user => user && user.id)
          .filter(user => {
            const name = normalizeText(user.name);
            const handle = normalizeText(user.handle);
            return firstTerm && (
              name === firstTerm ||
              handle === firstTerm ||
              name.includes(firstTerm) ||
              handle.includes(firstTerm)
            );
          })
          .slice(0, 3);

        const artistTrackResults = await Promise.allSettled(
          matchingUsers.map(user => {
            const params = new URLSearchParams({
              limit: "20",
              sort_method: "recent"
            });
            return fetch(
              AUDIUS_API + "/users/" + encodeURIComponent(user.id) + "/tracks?" + params
            ).then(response => {
              if (!response.ok) throw new Error("Artist tracks HTTP " + response.status);
              return response.json();
            });
          })
        );

        if (requestId !== state.onlineRequest) return;

        artistNames = matchingUsers.map(user => user.name || user.handle || "Исполнитель");
        artistTracks = artistTrackResults
          .filter(result => result.status === "fulfilled")
          .flatMap(result => result.value.data || [])
          .filter(item => item && item.id && item.title)
          .map(mapRemoteTrack);
      }

      const uniqueTracks = new Map();
      [...artistTracks, ...generalTracks].forEach(track => {
        if (!uniqueTracks.has(track.sourceId)) {
          uniqueTracks.set(track.sourceId, track);
        }
      });

      state.onlineTracks = [...uniqueTracks.values()];
      const artistLabel = artistNames.length
        ? " Профили: " + artistNames.join(", ") + "."
        : "";
      state.onlineStatus = state.onlineTracks.length
        ? "Найдено в Audius: " + state.onlineTracks.length + "." + artistLabel
        : "В Audius совпадений не найдено." + artistLabel;
      renderOnlineResults();
    } catch (error) {
      if (requestId !== state.onlineRequest) return;
      console.error("Audius search:", error);
      state.onlineTracks = [];
      state.onlineStatus = "Не удалось подключиться к каталогу. Проверь интернет и попробуй ещё раз.";
      renderOnlineResults();
    }
  }

  function renderOnlineResults() {
    let tracks = [...state.onlineTracks];
    if (state.version === "original") tracks = tracks.filter(track => !isRemix(track));
    else if (state.version === "remix") tracks = tracks.filter(isRemix);
    renderList($("#onlineResults"), tracks);
    const status = $("#onlineStatus");
    if (status) status.textContent = state.onlineStatus;
  }

  function isRemix(track) {
    const text = normalizeText(`${track.title} ${track.artist}`);
    const markers = new Set([
      "remix", "remixes", "remaster", "remastered",
      "edit", "mix", "bootleg", "mashup", "мэшап",
      "ремикс", "ремиксы", "ремастер"
    ]);
    return text.split(/\s+/).some(word => markers.has(word));
  }

  function parseTrackFilename(filename) {
    const clean = String(filename || "")
      .replace(/\.[^.]+$/, "")
      .trim();

    const separators = /\s+[-–—]\s+/;
    const parts = clean.split(separators);

    if (parts.length >= 2) {
      const artist = parts.shift().trim();
      const title = parts.join(" - ").trim();
      if (artist && title) return { artist, title };
    }

    return {
      artist: "Неизвестный исполнитель",
      title: clean || "Без названия"
    };
  }

  function normalizeText(value) {
    return String(value || "")
      .toLocaleLowerCase("ru")
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function getLibraryTracks() {
    let tracks = [...state.tracks];

    if (state.category === "favorites") {
      tracks = tracks.filter(track => state.favorites.has(track.id));
    } else if (state.category === "downloaded") {
      tracks = tracks.filter(track => Boolean(track.blob));
    }

    if (state.sort === "az") {
      tracks.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    } else {
      tracks.sort((a, b) => b.addedAt - a.addedAt);
    }

    return tracks;
  }

  function editDistanceAtMostOne(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else { i++; j++; }
    }
    if (i < a.length || j < b.length) edits++;
    return edits <= 1;
  }

  function getSearchTracks() {
    let tracks = [...state.tracks];

    if (state.version === "original") {
      tracks = tracks.filter(track => !isRemix(track));
    } else if (state.version === "remix") {
      tracks = tracks.filter(isRemix);
    }

    const query = normalizeText(state.search);
    if (query) {
      const terms = query.split(/\s+/).filter(Boolean);
      tracks = tracks.map(track => {
        const title = normalizeText(track.title);
        const artist = normalizeText(track.artist);
        const full = `${title} ${artist}`;
        let score = 0;

        for (const term of terms) {
          if (full.includes(term)) score += title.startsWith(term) ? 5 : 3;
          else {
            const words = full.split(/\s+/);
            const close = words.some(word =>
              word.length >= 5 && editDistanceAtMostOne(word, term)
            );
            if (!close) return null;
            score += 1;
          }
        }

        if (title === query) score += 10;
        return { track, score };
      }).filter(Boolean)
        .sort((a, b) => b.score - a.score || b.track.addedAt - a.track.addedAt)
        .map(item => item.track);
    } else {
      tracks = [];
    }

    if (state.sort === "az") {
      tracks.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    } else if (state.sort === "new") {
      tracks.sort((a, b) => b.addedAt - a.addedAt);
    }

    return tracks;
  }

  function trackRow(track) {
    return `
      <div class="track-row" data-track-id="${escapeHTML(track.id)}">
        <div class="track-cover">
          ${track.artwork
            ? `<img class="track-artwork" src="${escapeHTML(track.artwork)}" alt="" loading="lazy">`
            : "♫"}
        </div>

        <div class="track-info">
          <strong>${escapeHTML(track.title)}</strong>
          <span>${escapeHTML(track.artist)}</span>
        </div>

        <button data-action="favorite">
          ${state.favorites.has(track.id) ? "♥" : "♡"}
        </button>

        ${
          track.isRemote
            ? ""
            : state.selectionMode
              ? `<button data-action="select">
                  ${state.selected.has(track.id) ? "☑" : "□"}
                </button>`
              : `<button data-action="delete-one">⋯</button>`
        }

        <button data-action="play">▶</button>
      </div>
    `;
  }

  function renderList(element, tracks) {
    if (element) {
      element.innerHTML = tracks.map(trackRow).join("");
    }
  }

  function renderAll() {
    const recent = [...state.tracks]
      .sort((a, b) => b.addedAt - a.addedAt)
      .slice(0, 5);

    renderList($("#recentTracks"), recent);

    $("#homeEmpty")?.classList.toggle(
      "hidden",
      state.tracks.length > 0
    );

    const library = getLibraryTracks();

    renderList($("#libraryTracks"), library);

    $("#libraryEmpty")?.classList.toggle(
      "hidden",
      library.length > 0
    );

    const searchTracks = getSearchTracks();
    const visibleSearchTracks = searchTracks.slice(0, state.searchPageSize);
    renderList($("#searchResults"), visibleSearchTracks);
    renderOnlineResults();

    const hasQuery = Boolean(state.search.trim());
    $("#searchMessage")?.classList.toggle("hidden", hasQuery);
    $("#searchNoResults")?.classList.toggle(
      "hidden",
      !hasQuery || searchTracks.length > 0 || state.onlineTracks.length > 0 || Boolean(state.onlineStatus)
    );
    $("#loadMore")?.classList.toggle(
      "hidden",
      searchTracks.length <= visibleSearchTracks.length
    );

    if ($("#resultCount")) {
      $("#resultCount").textContent = hasQuery
        ? `${searchTracks.length} найдено`
        : "";
    }

    if ($("#trackCount")) {
      $("#trackCount").textContent =
        `${state.tracks.length} композиций`;
    }

    if ($("#profileName")) {
      $("#profileName").textContent = state.profile.name;
    }

    if ($("#profileAvatar")) {
      $("#profileAvatar").textContent =
        state.profile.name.trim().charAt(0).toUpperCase();
    }

    if ($("#deleteSelected")) {
      $("#deleteSelected").classList.toggle(
        "hidden",
        !state.selectionMode || state.selected.size === 0
      );

      $("#deleteSelected").textContent =
        `Удалить выбранные (${state.selected.size})`;
    }

    if ($("#selectTracks")) {
      $("#selectTracks").textContent =
        state.selectionMode ? "Отмена" : "Выбрать";
    }

    renderPlayer();
    renderMiniPlayer();
    renderQueue();
  }

  function openAudioPicker() {
    const picker = $("#audioFileInput");

    if (!picker) {
      notify("Не найден выбор файлов");
      return;
    }

    picker.accept = [
      "audio/*",
      ".mp3",
      ".m4a",
      ".aac",
      ".wav",
      ".ogg",
      ".flac",
      ".opus"
    ].join(",");

    picker.multiple = true;
    picker.click();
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
        const metadata = parseTrackFilename(file.name);
        const track = {
          id: makeId(),
          title: metadata.title,
          artist: metadata.artist,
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

  function updatePlayButtons() {
    const playing = !audio.paused;

    if ($("#miniPlay")) {
      $("#miniPlay").textContent = playing ? "Ⅱ" : "▶";
    }

    if ($("#mainPlayButton")) {
      $("#mainPlayButton").textContent = playing ? "Ⅱ" : "▶";
    }
  }

  function updateProgress() {
    if (!progressBar || !audio) return;

    const duration = audio.duration;
    const validDuration = Number.isFinite(duration) && duration > 0;

    progressBar.min = "0";
    progressBar.max = "1000";
    progressBar.step = "1";
    progressBar.disabled = !validDuration;

    if (validDuration && !isSeeking) {
      const percent = Math.max(
        0,
        Math.min(100, audio.currentTime / duration * 100)
      );

      progressBar.value = String(
        Math.round(percent * 10)
      );

      progressBar.style.background =
        `linear-gradient(to right,
          var(--accent) 0%,
          var(--accent) ${percent}%,
          #383838 ${percent}%,
          #383838 100%)`;
    }

    if ($("#currentTime")) {
      $("#currentTime").textContent = formatTime(audio.currentTime);
    }

    if ($("#duration")) {
      $("#duration").textContent = validDuration
        ? formatTime(duration)
        : "0:00";
    }
  }

  function seekAudio(value) {
    const duration = audio.duration;

    if (!Number.isFinite(duration) || duration <= 0) return;

    const fraction = Math.max(
      0,
      Math.min(1, Number(value) / 1000)
    );

    audio.currentTime = fraction * duration;
    updateProgress();
  }

  function renderPlayer() {
    const track = state.currentTrack;
    if (!track) return;

    if ($("#playerTitle")) $("#playerTitle").textContent = track.title;
    if ($("#playerArtist")) $("#playerArtist").textContent = track.artist;

    if ($("#lyricsText")) {
      $("#lyricsText").value = track.lyrics || "";
    }

    if ($("#favoriteCurrent")) {
      $("#favoriteCurrent").textContent =
        state.favorites.has(track.id) ? "♥" : "♡";
    }

    updatePlayButtons();
    updateProgress();
  }

  function renderMiniPlayer() {
    const track = state.currentTrack;
    const mini = $("#miniPlayer");

    if (!mini) return;

    mini.classList.toggle("hidden", !track);

    if (track) {
      $("#miniTitle").textContent = track.title;
      $("#miniArtist").textContent = track.artist;
    }
  }

  function renderQueue() {
    const list = $("#queueList");
    if (!list) return;

    list.innerHTML = state.queue.map(id => {
      const track = getTrack(id);
      if (!track) return "";

      return `
        <div class="track-row" data-track-id="${escapeHTML(id)}">
          <div class="track-info">
            <strong>${escapeHTML(track.title)}</strong>
            <span>${escapeHTML(track.artist)}</span>
          </div>
          <button data-action="play">▶</button>
        </div>
      `;
    }).join("") || "<p>Очередь пока пуста</p>";
  }

  function setCurrentTrack(track) {
    if (!track) return;

    if (state.currentUrl) {
      URL.revokeObjectURL(state.currentUrl);
    }

    state.currentTrack = track;
    state.currentUrl = track.isRemote ? null : URL.createObjectURL(track.blob);

    state.queue = state.tracks.map(item => item.id);

    audio.src = track.isRemote
      ? AUDIUS_API + "/tracks/" + encodeURIComponent(track.sourceId) + "/stream"
      : state.currentUrl;
    audio.load();

    if (progressBar) {
      progressBar.value = "0";
      progressBar.disabled = true;
      progressBar.style.background = "#383838";
    }

    if ($("#currentTime")) $("#currentTime").textContent = "0:00";
    if ($("#duration")) $("#duration").textContent = "0:00";

    audio.play().catch(() => {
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
        audio.play().catch(() => {
          notify("Не удалось запустить воспроизведение");
        });
      } else {
        audio.pause();
      }

      updatePlayButtons();
      return;
    }

    setCurrentTrack(track);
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
        else return;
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

    if (!confirm(`Удалить «${track.title}»?`)) return;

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

    if (!confirm(`Удалить выбранные песни (${ids.length})?`)) return;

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

    state.favorites = new Set(
      [...state.favorites].filter(id => !ids.includes(id))
    );

    state.queue = state.queue.filter(id => !ids.includes(id));
    state.selected.clear();
    state.selectionMode = false;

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

  function editProfile() {
    const name = prompt("Как тебя называть?", state.profile.name);
    if (name === null) return;

    state.profile.name = name.trim() || "Слушатель";
    saveSettings();
    renderAll();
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

  function saveLyrics() {
    if (!state.currentTrack) return;

    state.currentTrack.lyrics = $("#lyricsText")?.value || "";

    saveTrack(state.currentTrack)
      .then(() => notify("Текст сохранён"))
      .catch(() => notify("Не удалось сохранить текст"));
  }

  function showQueue() {
    $("#queuePanel")?.classList.remove("hidden");
    renderQueue();
  }

  document.addEventListener("click", event => {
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
      const id = actionButton.closest("[data-track-id]")?.dataset.trackId;

      if (action === "add-files") {
        openAudioPicker();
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
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);

        renderAll();
        return;
      }
    }

    const versionButton = event.target.closest("[data-version]");
    if (versionButton) {
      state.version = versionButton.dataset.version;

      $$("#versionFilters button").forEach(button => {
        button.classList.toggle("selected", button === versionButton);
      });

      renderAll();
      return;
    }

    const categoryButton = event.target.closest("[data-category]");
    if (categoryButton) {
      state.category = categoryButton.dataset.category;

      $$("#libraryFilters button").forEach(button => {
        button.classList.toggle("active", button === categoryButton);
      });

      renderAll();
    }
  });

  $("#audioFileInput")?.addEventListener("change", async event => {
    await importFiles(event.target.files);
    event.target.value = "";
  });

  let onlineSearchTimer = null;

  $("#searchInput")?.addEventListener("input", event => {
    state.search = event.target.value;
    state.searchPageSize = 20;
    state.onlineRequest++;
    state.onlineTracks = [];
    state.onlineStatus = event.target.value.trim().length >= 2 ? "Подготовка поиска…" : "";
    renderAll();

    clearTimeout(onlineSearchTimer);
    const query = event.target.value;
    onlineSearchTimer = setTimeout(() => searchAudius(query), 450);
  });

  $("#searchInput")?.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    const query = event.target.value.trim();
    if (!query) return;
    state.history = [query, ...state.history.filter(item => item !== query)].slice(0, 12);
    saveSettings();
    event.target.blur();
  });

  $("#loadMore")?.addEventListener("click", () => {
    state.searchPageSize += 20;
    renderAll();
  });

  $("#sortSelect")?.addEventListener("change", event => {
    state.sort = event.target.value;
    renderAll();
  });

  $("#clearSearch")?.addEventListener("click", () => {
    clearTimeout(onlineSearchTimer);
    state.onlineRequest++;
    state.onlineTracks = [];
    state.onlineStatus = "";
    $("#searchInput").value = "";
    state.search = "";
    state.searchPageSize = 20;
    renderAll();
  });

  $("#selectTracks")?.addEventListener("click", () => {
    state.selectionMode = !state.selectionMode;
    state.selected.clear();
    renderAll();
  });

  $("#deleteSelected")?.addEventListener("click", deleteSelected);

  $("#editProfile")?.addEventListener("click", editProfile);

  $("#clearHistory")?.addEventListener("click", () => {
    state.history = [];
    saveSettings();
    notify("История поиска очищена");
  });

  $("#openQueue")?.addEventListener("click", showQueue);
  $("#playerQueue")?.addEventListener("click", showQueue);

  $("#closeQueue")?.addEventListener("click", () => {
    $("#queuePanel")?.classList.add("hidden");
  });

  $("#closePlayer")?.addEventListener("click", () => {
    $("#playerScreen")?.classList.add("hidden");
  });

  function togglePlayback() {
    if (!state.currentTrack) return;

    if (audio.paused) {
      audio.play().catch(() => {
        notify("Не удалось запустить воспроизведение");
      });
    } else {
      audio.pause();
    }

    updatePlayButtons();
  }

  $("#mainPlayButton")?.addEventListener("click", togglePlayback);
  $("#miniPlay")?.addEventListener("click", togglePlayback);

  $("#previousButton")?.addEventListener("click", previousTrack);
  $("#miniPrevious")?.addEventListener("click", previousTrack);

  $("#nextButton")?.addEventListener("click", nextTrack);
  $("#miniNext")?.addEventListener("click", nextTrack);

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

    notify([
      "Повтор выключен",
      "Повтор одной песни",
      "Повтор всей очереди"
    ][state.repeat]);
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

  // Перемотка: подготовка ползунка
  if (progressBar) {
    progressBar.type = "range";
    progressBar.min = "0";
    progressBar.max = "1000";
    progressBar.step = "1";
    progressBar.value = "0";
    progressBar.disabled = true;

    progressBar.addEventListener("pointerdown", () => {
      isSeeking = true;
    });

    progressBar.addEventListener("pointerup", () => {
      isSeeking = false;
      updateProgress();
    });

    progressBar.addEventListener("touchstart", () => {
      isSeeking = true;
    }, { passive: true });

    progressBar.addEventListener("touchend", () => {
      isSeeking = false;
      updateProgress();
    }, { passive: true });

    progressBar.addEventListener("input", event => {
      seekAudio(event.target.value);
    });

    progressBar.addEventListener("change", event => {
      seekAudio(event.target.value);
      isSeeking = false;
      updateProgress();
    });
  }

  // Обновление времени и положения ползунка
  audio.addEventListener("loadedmetadata", updateProgress);
  audio.addEventListener("durationchange", updateProgress);
  audio.addEventListener("timeupdate", updateProgress);
  audio.addEventListener("seeked", updateProgress);

  audio.addEventListener("play", updatePlayButtons);
  audio.addEventListener("pause", updatePlayButtons);
  audio.addEventListener("ended", nextTrack);

  audio.addEventListener("error", () => {
    notify("Не удалось воспроизвести этот аудиофайл");
  });

  async function start() {
    loadSettings();

    try {
      await openDatabase();
      await loadTracks();
      notify("NEMFIL MUSIC готов");
    } catch (error) {
      console.error(error);
      notify("Ошибка хранилища. Открой сайт в Safari");
    }

    renderAll();
  }

  start();

})();

// Регистрация офлайн-режима
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js")
      .then(() => {
        console.log("NEMFIL MUSIC: офлайн-режим подключён");
      })
      .catch(error => {
        console.error("Ошибка Service Worker:", error);
      });
  });
}

