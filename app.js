
(() => {
  "use strict";

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];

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
    searchPageSize: 20,
    sort: "relevance",
    queue: [],
    repeat: 0,
    shuffle: false,
    profile: { name: "Слушатель" },
    history: [],
    catalogCache: {},
    catalogTracks: [],
    catalogArtists: [],
    catalogAlbums: [],
    catalogType: "all",
    catalogRequest: 0,
    catalogTimer: null,
    activePage: "home",
    touchStartX: 0,
    touchStartY: 0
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
    return state.tracks.find(track => track.id === id);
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
    const remote = Boolean(track.remote);
    return `
      <div class="track-row" data-track-id="${escapeHTML(track.id)}">
        <div class="track-cover">
          ${track.artwork
            ? `<img class="track-artwork" src="${escapeHTML(track.artwork)}" alt="" loading="lazy">`
            : "♫"}
        </div>
        <div class="track-info">
          <strong>${escapeHTML(track.title)}</strong>
          <span>${escapeHTML(track.artist)}${remote ? " · каталог" : ""}</span>
        </div>
        <button data-action="favorite" aria-label="В избранное">${state.favorites.has(track.id) ? "♥" : "♡"}</button>
        ${!remote && state.selectionMode
          ? `<button data-action="select">${state.selected.has(track.id) ? "☑" : "□"}</button>`
          : !remote ? `<button data-action="delete-one" aria-label="Удалить">⋯</button>` : ""}
        <button data-action="play" aria-label="${remote ? (track.previewUrl ? "Предпрослушать" : "Открыть релиз") : "Слушать"}">${remote && !track.previewUrl ? "↗" : "▶"}</button>
      </div>
    `;
  }

  function renderList(element, tracks) {
    if (element) {
      element.innerHTML = tracks.map(trackRow).join("");
    }
  }

  function renderCatalog() {
    const list = $("#catalogResults");
    if (!list) return;
    const tracks = state.catalogTracks.filter(track =>
      state.version === "all" ||
      (state.version === "remix" ? isRemix(track) : !isRemix(track))
    );
    const artists = state.catalogArtists;
    const albums = state.catalogAlbums;
    const showTracks = state.catalogType === "all" || state.catalogType === "tracks";
    const showArtists = state.catalogType === "all" || state.catalogType === "artists";
    const showAlbums = state.catalogType === "all" || state.catalogType === "albums";
    const sections = [];
    if (showArtists && artists.length) {
      sections.push('<div class="catalog-subheading">Исполнители</div>' + artists.slice(0, 12).map(item => `
        <button class="catalog-entity-row" data-catalog-artist="${escapeHTML(item.artistName)}">
          <span class="catalog-entity-avatar">♫</span>
          <span class="catalog-entity-info"><strong>${escapeHTML(item.artistName)}</strong><small>${escapeHTML(item.primaryGenreName || "Исполнитель")}</small></span>
          <span class="catalog-entity-arrow">›</span>
        </button>`).join(""));
    }
    if (showAlbums && albums.length) {
      sections.push('<div class="catalog-subheading">Альбомы</div>' + albums.slice(0, 16).map(item => `
        <a class="catalog-album-row" href="${escapeHTML(item.collectionViewUrl || item.trackViewUrl || "#")}" target="_blank" rel="noopener">
          <span class="catalog-album-cover">${item.artworkUrl100 ? `<img src="${escapeHTML(item.artworkUrl100.replace("100x100bb","300x300bb"))}" alt="" loading="lazy">` : "♫"}</span>
          <span class="catalog-entity-info"><strong>${escapeHTML(item.collectionName || "Без названия")}</strong><small>${escapeHTML(item.artistName || "Неизвестный исполнитель")} · ${Number(item.trackCount) || "—"} треков</small></span>
          <span class="catalog-entity-arrow">↗</span>
        </a>`).join(""));
    }
    if (showTracks && tracks.length) {
      sections.push('<div class="catalog-subheading">Треки</div>' + tracks.map(trackRow).join(""));
    }
    list.innerHTML = sections.join("");
    const total = (showTracks ? tracks.length : 0) + (showArtists ? artists.length : 0) + (showAlbums ? albums.length : 0);
    $("#catalogHeading")?.classList.toggle("hidden", !total);
    if ($("#catalogCount")) $("#catalogCount").textContent = total ? String(total) : "";
  }

  async function requestCatalog(url) {
    // Apple официально требует JSONP callback для кросс-доменных запросов.
    // Поэтому сначала используем динамический script, а fetch оставляем резервом.
    const jsonpRequest = () => new Promise((resolve, reject) => {
      const callbackName = "nemfilCatalog_" +
        Date.now().toString(36) + "_" +
        Math.random().toString(36).slice(2, 9);
      const script = document.createElement("script");
      let settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        script.remove();
        try { delete window[callbackName]; }
        catch { window[callbackName] = undefined; }
      };
      const finish = (error, data) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(data);
      };
      const timeout = setTimeout(
        () => finish(new Error("JSONP timeout")),
        10000
      );
      window[callbackName] = data => {
        if (!data || !Array.isArray(data.results)) {
          finish(new Error("invalid catalog response"));
        } else {
          finish(null, data);
        }
      };
      script.onerror = () => finish(new Error("Apple catalog script failed"));
      script.src = url + "&callback=" + encodeURIComponent(callbackName);
      document.head.appendChild(script);
    });

    try {
      return await jsonpRequest();
    } catch (jsonpError) {
      // Резерв: прямой JSON-запрос, если загрузка JSONP запрещена браузером.
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const response = await fetch(url, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          signal: controller.signal,
          headers: { "Accept": "application/json" }
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        if (!data || !Array.isArray(data.results)) {
          throw new Error("invalid catalog response");
        }
        return data;
      } catch (fetchError) {
        throw new Error(
          "JSONP: " + jsonpError.message + "; fetch: " +
          (fetchError.name === "AbortError" ? "timeout" : fetchError.message)
        );
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  async function searchCatalog(query) {
    const requestId = ++state.catalogRequest;
    const status = $("#catalogStatus");
    const cleanQuery = query.trim();

    if (!cleanQuery) {
      state.catalogTracks = [];
      state.catalogArtists = [];
      state.catalogAlbums = [];
      renderCatalog();
      status?.classList.add("hidden");
      return;
    }

    status?.classList.remove("hidden");
    if (status) status.textContent = "Ищем в музыкальном каталоге…";

    // Один запрос на один поисковый ввод: Apple ограничивает частоту запросов.
    // В режиме «Всё» ищем песни, а артистов и альбомы собираем из этих результатов.
    const entity = state.catalogType === "artists"
      ? "musicArtist"
      : state.catalogType === "albums"
        ? "album"
        : "song";
    const cacheKey = cleanQuery.toLocaleLowerCase("ru") + "::" + entity;

    try {
      let results = state.catalogCache[cacheKey];
      if (!results) {
        const url = "https://itunes.apple.com/search?term=" +
          encodeURIComponent(cleanQuery) +
          "&entity=" + encodeURIComponent(entity) +
          "&limit=50&media=music";
        const data = await requestCatalog(url);
        results = Array.isArray(data.results) ? data.results : [];
        state.catalogCache[cacheKey] = results;
      }

      if (requestId !== state.catalogRequest) return;

      const unique = (items, keyFn) => {
        const seen = new Set();
        return items.filter(item => {
          const key = keyFn(item);
          if (key == null || key === "" || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      };

      const songResults = entity === "song" ? results : [];
      state.catalogTracks = unique(songResults, item => item.trackId)
        .filter(item => item.trackName && item.artistName)
        .map(item => ({
          id: "catalog-" + item.trackId,
          title: item.trackName,
          artist: item.artistName,
          artwork: item.artworkUrl100
            ? item.artworkUrl100.replace("100x100bb", "600x600bb")
            : "",
          trackUrl: item.trackViewUrl || "",
          previewUrl: item.previewUrl || "",
          album: item.collectionName || "",
          remote: true,
          addedAt: 0
        }));

      if (entity === "musicArtist") {
        state.catalogArtists = unique(results, item => item.artistId)
          .filter(item => item.artistName);
        state.catalogAlbums = [];
      } else if (entity === "album") {
        state.catalogArtists = [];
        state.catalogAlbums = unique(results, item => item.collectionId)
          .filter(item => item.collectionName && item.artistName);
      } else {
        state.catalogArtists = unique(songResults, item => item.artistId)
          .filter(item => item.artistName)
          .map(item => ({
            artistId: item.artistId,
            artistName: item.artistName,
            primaryGenreName: item.primaryGenreName || "Исполнитель"
          }));
        state.catalogAlbums = unique(songResults, item => item.collectionId)
          .filter(item => item.collectionName && item.artistName)
          .map(item => ({
            collectionId: item.collectionId,
            collectionName: item.collectionName,
            artistName: item.artistName,
            trackCount: item.trackCount,
            artworkUrl100: item.artworkUrl100,
            collectionViewUrl: item.collectionViewUrl
          }));
      }

      renderCatalog();
      const total = state.catalogTracks.length +
        state.catalogArtists.length + state.catalogAlbums.length;

      if (status) {
        status.textContent = total
          ? `Найдено: ${state.catalogTracks.length} треков, ${state.catalogArtists.length} исполнителей, ${state.catalogAlbums.length} альбомов. Доступность предпрослушивания зависит от релиза.`
          : "Ничего не найдено. Попробуй другое написание.";
      }

      if (total) {
        state.history = [cleanQuery, ...state.history.filter(item => item !== cleanQuery)].slice(0, 12);
        saveSettings();
      }
    } catch (error) {
      if (requestId !== state.catalogRequest) return;
      console.error("NEMFIL catalog search:", error);
      state.catalogTracks = [];
      state.catalogArtists = [];
      state.catalogAlbums = [];
      renderCatalog();
      if (status) {
        status.textContent = "Каталог не ответил: " + String(error?.message || "ошибка сети").slice(0, 110);
      }
    }
  }
  function scheduleCatalogSearch(query) {
    clearTimeout(state.catalogTimer);
    state.catalogTimer = setTimeout(() => searchCatalog(query), 900);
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
    renderCatalog();

    const hasQuery = Boolean(state.search.trim());
    $("#searchMessage")?.classList.toggle("hidden", hasQuery);
    if (!hasQuery) { state.catalogTracks = []; renderCatalog(); $("#catalogStatus")?.classList.add("hidden"); }
    $("#searchNoResults")?.classList.add("hidden");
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
    const order = ["home", "search", "library", "profile"];
    state.activePage = page;
    $$(".page").forEach(element => {
      element.classList.toggle(
        "active",
        element.id === `page-${page}`
      );
      if (element.id === `page-${page}`) {
        element.removeAttribute("data-direction");
        element.classList.remove("page-enter");
      }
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

    if (state.currentUrl && state.currentUrl.startsWith("blob:")) {
      URL.revokeObjectURL(state.currentUrl);
    }

    if (track.remote && !track.previewUrl) {
      if (track.trackUrl) window.open(track.trackUrl, "_blank", "noopener");
      else notify("У этого релиза нет доступного предпрослушивания");
      return;
    }

    state.currentTrack = track;
    state.currentUrl = track.remote ? null : URL.createObjectURL(track.blob);
    state.queue = track.remote
      ? state.catalogTracks.map(item => item.id)
      : state.tracks.map(item => item.id);

    const playerCover = $("#playerCover");
    if (playerCover) {
      playerCover.textContent = "♫";
      playerCover.style.backgroundImage = track.artwork
        ? 'url("' + track.artwork.replace(/"/g, "") + '")'
        : "";
      playerCover.style.backgroundSize = "cover";
      playerCover.style.backgroundPosition = "center";
    }

    audio.pause();
    audio.src = track.remote ? track.previewUrl : (state.currentUrl || "");
    audio.load();

    if (progressBar) {
      progressBar.value = "0";
      progressBar.disabled = true;
      progressBar.style.background = "#383838";
    }
    if ($("#currentTime")) $("#currentTime").textContent = "0:00";
    if ($("#duration")) $("#duration").textContent = "0:00";

    audio.play().catch(() => notify("Не удалось запустить воспроизведение"));
    $("#playerScreen")?.classList.remove("hidden");
    renderAll();
    if (track.remote) notify("Короткое предпрослушивание · Apple Music");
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
    const playlist = state.currentTrack?.remote ? state.catalogTracks : state.tracks;
    if (!playlist.length) return;

    if (state.repeat === 1 && state.currentTrack) {
      audio.currentTime = 0;
      audio.play();
      return;
    }

    let index = playlist.findIndex(track => track.id === state.currentTrack?.id);
    if (state.shuffle) {
      index = Math.floor(Math.random() * playlist.length);
    } else {
      index++;
      if (index >= playlist.length) {
        if (state.repeat === 2) index = 0;
        else return;
      }
    }
    setCurrentTrack(playlist[index]);
  }

  function previousTrack() {
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    const playlist = state.currentTrack?.remote ? state.catalogTracks : state.tracks;
    if (!playlist.length) return;
    let index = playlist.findIndex(track => track.id === state.currentTrack?.id);
    index--;
    if (index < 0) index = playlist.length - 1;
    if (playlist[index]) setCurrentTrack(playlist[index]);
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

      if (state.currentUrl && state.currentUrl.startsWith("blob:")) URL.revokeObjectURL(state.currentUrl);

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

  // Делегированная обработка нажатий — без анимаций и жестов.
  document.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;

    const actionButton = target.closest("[data-action]");
    const navButton = target.closest("[data-page]");
    const goButton = target.closest("[data-go]");
    const catalogArtistButton = target.closest("[data-catalog-artist]");
    if (catalogArtistButton) {
      const query = catalogArtistButton.dataset.catalogArtist;
      state.catalogType = "tracks";
      $("#catalogTypeFilters button").forEach(button => button.classList.toggle("selected", button.dataset.catalogType === "tracks"));
      openPage("search");
      const input = $("#searchInput");
      if (input) input.value = query;
      state.search = query;
      state.searchPageSize = 20;
      renderAll();
      scheduleCatalogSearch(query);
      return;
    }

    const artistButton = target.closest("[data-artist-search]");

    if (artistButton) {
      const query = artistButton.dataset.artistSearch;
      openPage("search");
      const input = $("#searchInput");
      if (input) input.value = query;
      state.search = query;
      state.searchPageSize = 20;
      renderAll();
      scheduleCatalogSearch(query);
      return;
    }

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
        const remoteTrack = state.catalogTracks.find(track => track.id === id);
        if (remoteTrack) {
          if (remoteTrack.previewUrl) setCurrentTrack(remoteTrack);
          else if (remoteTrack.trackUrl) window.open(remoteTrack.trackUrl, "_blank", "noopener");
          else notify("У этого релиза нет доступного предпрослушивания");
          return;
        }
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

    const versionButton = target.closest("[data-version]");
    if (versionButton) {
      state.version = versionButton.dataset.version;
      $$("#versionFilters button").forEach(button => {
        button.classList.toggle("selected", button === versionButton);
      });
      renderAll();
      return;
    }

    const categoryButton = target.closest("[data-category]");
    if (categoryButton) {
      state.category = categoryButton.dataset.category;
      $$("#libraryFilters button").forEach(button => {
        button.classList.toggle("active", button === categoryButton);
      });
      renderAll();
    }
  }, true);

  $("#audioFileInput")?.addEventListener("change", async event => {
    await importFiles(event.target.files);
    event.target.value = "";
  });

  $("#searchInput")?.addEventListener("input", event => {
    state.search = event.target.value;
    state.searchPageSize = 20;
    renderAll();
    scheduleCatalogSearch(state.search);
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

  $("#catalogTypeFilters button").forEach(button => {
    button.addEventListener("click", () => {
      state.catalogType = button.dataset.catalogType || "all";
      $("#catalogTypeFilters button").forEach(item => item.classList.toggle("selected", item === button));
      state.catalogTracks = [];
      state.catalogArtists = [];
      state.catalogAlbums = [];
      renderCatalog();
      if (state.search.trim()) scheduleCatalogSearch(state.search);
    });
  });

  $("#sortSelect")?.addEventListener("change", event => {
    state.sort = event.target.value;
    renderAll();
  });

  $("#clearSearch")?.addEventListener("click", () => {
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

