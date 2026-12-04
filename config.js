
window.NEMFIL_CONFIG = {
  // Название приложения
  appName: "NEMFIL MUSIC",
  version: "2.2.0",

  // Настройки локальной библиотеки
  library: {
    storageKey: "nemfil_music_library_v2",
    settingsKey: "nemfil_music_settings_v2",
    profileKey: "nemfil_music_profile_v2",
    queueKey: "nemfil_music_queue_v2",
    historyKey: "nemfil_music_history_v2"
  },

  // Публичный каталог Audius для поиска и онлайн-воспроизведения.
  searchEndpoint: "https://discoveryprovider.audius.co/v1",

  // Настройки поиска
  search: {
    resultsPerPage: 20,
    defaultVersionFilter: "original",
    defaultSort: "relevance",
    allowRemixes: true,
    typoTolerance: true
  },

  // Настройки плеера
  player: {
    defaultVolume: 0.8,
    rememberLastTrack: true,
    rememberPosition: true
  },

  // Ограничения интерфейса
  interface: {
    theme: "dark",
    accentColor: "#b7ff3c",
    animations: true
  }
};

