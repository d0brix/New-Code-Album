"use strict";

const ui = Object.fromEntries([
  "catalog", "load-status", "album", "cover", "edition", "album-title",
  "track-count", "now-playing", "audio", "playback-status", "tracks",
  "ru-text", "bg-text",
].map(id => [id, document.getElementById(id)]));

const params = new URLSearchParams(location.search);
const audio = ui.audio;
let currentTrack;
let lyricsRequest;

function pageUrl(albumId, trackId) {
  const url = new URL(location.pathname, location.href);
  url.searchParams.set("album", albumId);
  if (trackId) url.searchParams.set("track", trackId);
  return url;
}

async function get(url, type, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response[type]();
}

function showPlaybackStatus(message = "") {
  ui["playback-status"].textContent = message;
  ui["playback-status"].hidden = !message;
}

async function showLyrics(panel, path, instrumental, base, signal) {
  panel.lang = "bg";
  if (!path) {
    panel.textContent = instrumental ? "Инструментал." : "Текстът още не е добавен.";
    return;
  }
  panel.textContent = "Зареждане…";
  try {
    const body = await get(new URL(path, base), "text", signal);
    if (signal.aborted) return;
    if (panel === ui["ru-text"]) panel.lang = "ru";
    panel.textContent = body.trim();
  } catch {
    if (!signal.aborted) panel.textContent = "Текстът не може да се зареди.";
  }
}

function appendTrackRow(track, onSelect) {
  const item = document.createElement("li");
  const row = document.createElement(track.audio ? "button" : "div");
  const number = document.createElement("span");
  number.className = "track-number";
  number.textContent = track.id;
  const title = document.createElement("span");
  title.textContent = track.title ?? "Предстояща песен";
  if (track.title) title.lang = "ru";
  const detail = document.createElement("span");
  detail.className = "track-detail";
  detail.textContent = track.audio ? track.duration ?? "" : "Предстои";
  row.append(number, title, detail);
  if (track.audio) {
    row.type = "button";
    row.addEventListener("click", () => onSelect(track));
  } else {
    row.className = "unavailable";
  }
  item.append(row);
  ui.tracks.append(item);
  return row;
}

async function start() {
  const catalogUrl = new URL("albums/catalog.json", document.baseURI);
  const catalog = await get(catalogUrl, "json");
  const entry = catalog.albums.find(album => album.id === params.get("album"))
    ?? catalog.albums.find(album => album.id === catalog.default);
  const manifestUrl = new URL(entry.manifest, catalogUrl);
  const album = await get(manifestUrl, "json");
  const playable = album.tracks.filter(track => track.audio);
  const buttons = new Map();

  for (const option of catalog.albums) {
    const link = document.createElement("a");
    link.href = pageUrl(option.id).href;
    link.textContent = option.title;
    link.lang = "ru";
    if (option.id === entry.id) link.setAttribute("aria-current", "page");
    ui.catalog.append(link);
  }

  document.title = `${album.title} | ${album.artist}`;
  ui["album-title"].textContent = album.title;
  ui.cover.src = new URL(album.cover, manifestUrl).href;
  ui.cover.alt = album.title;
  ui.edition.textContent = "Работен преглед";
  ui.edition.hidden = !album.draft;
  ui["track-count"].textContent = album.draft
    ? `${playable.length} от ${album.tracks.length} песни за слушане`
    : `${album.tracks.length} песни`;

  function select(track, { play = false, updateUrl = false } = {}) {
    if (updateUrl) history.replaceState(null, "", pageUrl(entry.id, track.id));
    if (currentTrack?.id !== track.id) {
      buttons.get(currentTrack?.id)?.removeAttribute("aria-current");
      currentTrack = track;
      buttons.get(track.id).setAttribute("aria-current", "true");
      showPlaybackStatus();
      audio.src = new URL(track.audio, manifestUrl).href;
      ui["now-playing"].textContent = `${track.id} · ${track.title}`;
      lyricsRequest?.abort();
      lyricsRequest = new AbortController();
      const signal = lyricsRequest.signal;
      void showLyrics(ui["ru-text"], track.lyricsRu, track.instrumental, manifestUrl, signal);
      void showLyrics(ui["bg-text"], track.lyricsBg, track.instrumental, manifestUrl, signal);
    }
    if (play) {
      audio.play().catch(error => {
        if (error.name === "AbortError" || currentTrack !== track) return;
        showPlaybackStatus("Записът не тръгна. Опитай от бутона за възпроизвеждане.");
      });
    }
  }

  for (const track of album.tracks) {
    const button = appendTrackRow(track, selected => select(selected, { play: true, updateUrl: true }));
    if (track.audio) buttons.set(track.id, button);
  }

  audio.addEventListener("playing", () => showPlaybackStatus());
  audio.addEventListener("error", () => showPlaybackStatus("Записът не може да се зареди."));
  audio.addEventListener("ended", () => {
    const position = playable.findIndex(track => track.id === currentTrack?.id);
    const next = playable[position + 1];
    if (position >= 0 && next) select(next, { play: true, updateUrl: true });
  });

  const requested = params.get("track")?.padStart(2, "0");
  const initialTrack = playable.find(track => track.id === requested) ?? playable[0];
  if (initialTrack) select(initialTrack);
  else {
    ui["now-playing"].textContent = "Записите предстоят.";
    audio.hidden = true;
  }
  ui["load-status"].hidden = true;
  ui.album.hidden = false;
}

if (location.protocol === "file:") {
  ui["load-status"].textContent = "Отвори сайта през локалния сървър, описан в START-HERE.md.";
} else {
  start().catch(error => {
    console.error(error);
    ui["load-status"].textContent = "Албумът не може да се зареди. Провери файловете и опитай отново.";
  });
}
