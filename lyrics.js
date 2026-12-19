const editor = document.getElementById("editor");
const player = document.getElementById("player");
const fileInput = document.getElementById("audio-file");
const rawInput = document.getElementById("raw-lyrics");

const controlsPanel = document.getElementById("controls");
const syncPanel = document.getElementById("sync-panel");
const syncInfo = document.getElementById("sync-info");
const playBtn = document.getElementById("play-btn");
const exportBtn = document.getElementById("export-btn");
const statusMsg = document.getElementById("status-msg");

const playbackBar = document.getElementById("playback-bar");
const togglePlayBtn = document.getElementById("toggle-play-btn");
const seekBar = document.getElementById("seek-bar");
const currentTimeEl = document.getElementById("current-time");
const totalTimeEl = document.getElementById("total-time");
const showPlayerBtn = document.getElementById("show-player-btn");
const playerToast = document.getElementById("player-toast");

let isPlayerHidden = false;
let toastTimer = null;

let parsedLyrics = [];
let triggered = new Set();
let syncIndex = 0;
let isSyncActive = false;
let lastRawText = "";
let typeTimer = null;
let isSeeking = false;
let currentAudioFile = null;
let currentAudioUrl = null;

function showStatus(text, isError = false) {
  statusMsg.textContent = text;
  statusMsg.style.color = isError ? "#ff7b72" : "#3fb950";
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getNormalizedRawText() {
  return rawInput.value
    .split("\n")
    .map(l => l.trim())
    .filter(l => l.length > 0)
    .join("\n");
}

function getPlainLineText(lineObj) {
  return lineObj.tokens.map(t => t.text).join("");
}

// Pola pembungkus sintaks otomatis berdasarkan isi lirik
function autoWrapSyntax(lineText, idx, total) {
  const clean = lineText.replace(/"/g, "'");
  if (idx === 0) {
    return [
      { text: "function ", cls: "kw" },
      { text: "playSong", cls: "fn" },
      { text: "(", cls: "" },
      { text: `"${clean}"`, cls: "str" },
      { text: ") {", cls: "" }
    ];
  }
  if (idx === total - 1) {
    return [
      { text: "  return ", cls: "kw" },
      { text: `"${clean}"`, cls: "str" },
      { text: "; }", cls: "" }
    ];
  }
  if (clean.endsWith("?")) {
    return [
      { text: "  query", cls: "fn" },
      { text: "(", cls: "" },
      { text: `"${clean}"`, cls: "str" },
      { text: ");", cls: "" }
    ];
  }
  if (/^(and|but|so|cause|'cause|while|if)/i.test(clean)) {
    return [
      { text: "  await ", cls: "kw" },
      { text: "feel", cls: "fn" },
      { text: "(", cls: "" },
      { text: `"${clean}"`, cls: "str" },
      { text: ");", cls: "" }
    ];
  }
  if (/^(don't|never|no|not)/i.test(clean)) {
    return [
      { text: "  // ", cls: "cmt" },
      { text: `"${clean}"`, cls: "str" }
    ];
  }
  const styles = [
    [
      { text: "  const ", cls: "kw" },
      { text: "line = ", cls: "" },
      { text: `"${clean}"`, cls: "str" },
      { text: ";", cls: "" }
    ],
    [
      { text: "  emit", cls: "fn" },
      { text: "(", cls: "" },
      { text: `"${clean}"`, cls: "str" },
      { text: ");", cls: "" }
    ],
    [
      { text: "  let ", cls: "kw" },
      { text: "memory = ", cls: "" },
      { text: `"${clean}"`, cls: "str" },
      { text: ";", cls: "" }
    ]
  ];
  return styles[idx % styles.length];
}

function buildLyricsFromText() {
  const normalized = getNormalizedRawText();
  if (!normalized) return false;

  const lines = normalized.split("\n");
  if (normalized !== lastRawText || parsedLyrics.length !== lines.length) {
    parsedLyrics = lines.map((text, idx) => ({
      sec: idx * 4,
      speed: 35,
      tokens: autoWrapSyntax(text, idx, lines.length)
    }));
    lastRawText = normalized;
  }
  return true;
}

function renderEditor() {
  editor.innerHTML = "";
  parsedLyrics.forEach((line, idx) => {
    const div = document.createElement("div");
    div.className = "line";
    div.id = "line-" + idx;
    div.textContent = getPlainLineText(line);
    editor.appendChild(div);
  });
}

function resetEditorPosition() {
  document.querySelectorAll(".line").forEach(el => el.classList.remove("active"));
  editor.style.transform = "translate(-50%, 42vh)";
}

function renderFullLine(idx) {
  const lineObj = parsedLyrics[idx];
  const lineEl = document.getElementById("line-" + idx);
  if (!lineObj || !lineEl) return;

  lineEl.classList.add("shown");
  if (lineEl.dataset.complete === "1") return;

  lineEl.innerHTML = "";
  lineObj.tokens.forEach(t => {
    const span = document.createElement("span");
    if (t.cls) span.className = t.cls;
    span.textContent = t.text;
    lineEl.appendChild(span);
  });
  lineEl.dataset.complete = "1";
}

function resetLineToPlain(idx) {
  const lineObj = parsedLyrics[idx];
  const lineEl = document.getElementById("line-" + idx);
  if (!lineObj || !lineEl) return;

  lineEl.classList.remove("shown", "active");
  lineEl.textContent = getPlainLineText(lineObj);
  delete lineEl.dataset.complete;
}

function resetEditorToHidden() {
  clearInterval(typeTimer);
  triggered.clear();
  document.querySelectorAll(".cursor").forEach(c => c.remove());
  parsedLyrics.forEach((_, idx) => resetLineToPlain(idx));
  resetEditorPosition();
}

function focusLine(idx) {
  const lineEl = document.getElementById("line-" + idx);
  if (!lineEl) return;
  document.querySelectorAll(".line").forEach(el => el.classList.remove("active"));
  lineEl.classList.add("shown", "active");
  const centerOffset = window.innerHeight * 0.42 - lineEl.offsetTop;
  editor.style.transform = `translate(-50%, ${centerOffset}px)`;
}

function typeLine(idx) {
  const lineObj = parsedLyrics[idx];
  const lineEl = document.getElementById("line-" + idx);
  if (!lineObj || !lineEl) return;

  clearInterval(typeTimer);
  for (let prev = 0; prev < idx; prev++) {
    renderFullLine(prev);
  }

  focusLine(idx);
  document.querySelectorAll(".cursor").forEach(c => c.remove());
  lineEl.innerHTML = "";
  delete lineEl.dataset.complete;

  const cursor = document.createElement("span");
  cursor.className = "cursor";
  lineEl.appendChild(cursor);

  const charQueue = [];
  lineObj.tokens.forEach(t => {
    for (const ch of t.text) charQueue.push({ ch, cls: t.cls });
  });

  let i = 0;
  typeTimer = setInterval(() => {
    if (!isSyncActive && player.paused) return;
    if (i < charQueue.length) {
      const span = document.createElement("span");
      if (charQueue[i].cls) span.className = charQueue[i].cls;
      span.textContent = charQueue[i].ch;
      lineEl.insertBefore(span, cursor);
      i++;
    } else {
      clearInterval(typeTimer);
      lineEl.dataset.complete = "1";
    }
  }, lineObj.speed || 35);
}

// Menyesuaikan tampilan baris saat seek bar digeser
function syncEditorToTime(targetSec, animateCurrent = false) {
  clearInterval(typeTimer);
  triggered.clear();
  document.querySelectorAll(".cursor").forEach(c => c.remove());

  let activeIdx = -1;
  parsedLyrics.forEach((item, idx) => {
    if (targetSec >= item.sec) activeIdx = idx;
  });

  parsedLyrics.forEach((_, idx) => {
    if (idx < activeIdx || (idx === activeIdx && !animateCurrent)) {
      triggered.add(idx);
      renderFullLine(idx);
    } else if (idx === activeIdx && animateCurrent) {
      triggered.add(idx);
    } else {
      resetLineToPlain(idx);
    }
  });

  if (activeIdx >= 0) {
    if (animateCurrent) {
      typeLine(activeIdx);
    } else {
      focusLine(activeIdx);
    }
  } else {
    resetEditorPosition();
  }
}

function initSong(syncMode) {
  if (fileInput.files.length === 0) {
    alert("Pilih file MP3 lagunya dulu!");
    return;
  }
  if (!buildLyricsFromText()) {
    alert("Tempel lirik lagunya dulu di kotak teks!");
    return;
  }

  const selectedFile = fileInput.files[0];
  if (selectedFile !== currentAudioFile) {
    if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
    currentAudioFile = selectedFile;
    currentAudioUrl = URL.createObjectURL(selectedFile);
    player.src = currentAudioUrl;
  }

  clearInterval(typeTimer);
  renderEditor();
  triggered.clear();
  syncIndex = 0;
  isSyncActive = syncMode;
  showStatus("");

  controlsPanel.style.display = "none";
  syncPanel.style.display = syncMode ? "block" : "none";
  playbackBar.style.display = syncMode ? "none" : "flex";
  setMiniPlayerHidden(false, false);

  if (syncMode) {
    syncInfo.innerHTML = `Lirik disembunyikan — Tekan <b>SPASI</b> untuk memunculkan baris 1/${parsedLyrics.length}`;
  }

  player.currentTime = 0;
  currentTimeEl.textContent = "00:00";
  seekBar.value = 0;
  if (Number.isFinite(player.duration) && player.duration > 0) {
    seekBar.max = player.duration;
    totalTimeEl.textContent = formatTime(player.duration);
  }

  // Biarkan semua baris tersembunyi sampai Spasi ditekan atau timestamp masuk
  resetEditorPosition();
  player.play().catch(err => console.warn(err));
}

function finishSync() {
  clearInterval(typeTimer);
  isSyncActive = false;
  player.pause();
  syncPanel.style.display = "none";
  controlsPanel.style.display = "block";
  playBtn.style.display = "block";
  exportBtn.style.display = "block";
  showStatus("Sinkronisasi tersimpan! Kamu bisa langsung Play atau Export JSON.");
}

// === Kontrol Mini Playback ===
function togglePlayPause() {
  if (player.paused) {
    if (player.ended) {
      replaySong();
    } else {
      player.play().catch(err => console.warn(err));
    }
  } else {
    player.pause();
  }
}

function replaySong() {
  player.currentTime = 0;
  seekBar.value = 0;
  currentTimeEl.textContent = "00:00";
  resetEditorToHidden();
  player.play().catch(err => console.warn(err));
}

function backToMenu() {
  clearInterval(typeTimer);
  isSyncActive = false;
  player.pause();
  playbackBar.style.display = "none";
  setMiniPlayerHidden(false, false);
  syncPanel.style.display = "none";
  controlsPanel.style.display = "block";
}

function backToMenu() {
  clearInterval(typeTimer);
  isSyncActive = false;
  player.pause();
  playbackBar.style.display = "none";
  setMiniPlayerHidden(false, false); // <-- baris dari langkah C (di dalam backToMenu)
  syncPanel.style.display = "none";
  controlsPanel.style.display = "block";
} // <-- tutup fungsi backToMenu()

// === Taruh 3 fungsi barunya DI SINI (di luar/di bawah) ===

function showPlayerToast(text) {
  playerToast.textContent = text;
  playerToast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    playerToast.classList.remove("show");
  }, 2500);
}

function setMiniPlayerHidden(hide, showHint = true) {
  isPlayerHidden = hide;
  const inPlayMode = !isSyncActive && playbackBar.style.display === "flex";

  if (hide && inPlayMode) {
    if (document.activeElement && playbackBar.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    playbackBar.classList.add("is-hidden");
    showPlayerBtn.style.display = "flex";
    if (showHint) {
      showPlayerToast("Mini player disembunyikan • Tekan H atau klik ▲");
    }
  } else {
    playbackBar.classList.remove("is-hidden");
    showPlayerBtn.style.display = "none";
    playerToast.classList.remove("show");
    clearTimeout(toastTimer);
  }
}

function toggleMiniPlayer(forceHide) {
  const inPlayMode = !isSyncActive && playbackBar.style.display === "flex";
  if (!inPlayMode) return;
  const nextHide = typeof forceHide === "boolean" ? forceHide : !isPlayerHidden;
  setMiniPlayerHidden(nextHide, true);
}

// === Export & Import JSON ===
function exportLyrics() {
  if (parsedLyrics.length === 0) {
    showStatus("Belum ada data lirik yang bisa di-export.", true);
    return;
  }

  const payload = {
    version: 1,
    rawLyrics: rawInput.value,
    lyrics: parsedLyrics
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const baseName = fileInput.files[0]
    ? fileInput.files[0].name.replace(/\.[^/.]+$/, "")
    : "lyrics-sync";

  a.href = url;
  a.download = `${baseName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  showStatus(`Berhasil mengunduh ${baseName}.json`);
}

function importLyrics(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      const lyricsArr = Array.isArray(data) ? data : data.lyrics;

      const isValid =
        Array.isArray(lyricsArr) &&
        lyricsArr.length > 0 &&
        lyricsArr.every(
          item =>
            item &&
            typeof item.sec === "number" &&
            Array.isArray(item.tokens) &&
            item.tokens.every(t => t && typeof t.text === "string")
        );

      if (!isValid) {
        showStatus("Format file JSON tidak valid!", true);
        return;
      }

      parsedLyrics = lyricsArr.map(item => ({
        sec: item.sec,
        speed: typeof item.speed === "number" ? item.speed : 35,
        tokens: item.tokens.map(t => ({ text: t.text, cls: t.cls || "" }))
      }));

      if (typeof data.rawLyrics === "string" && data.rawLyrics.trim().length > 0) {
        rawInput.value = data.rawLyrics;
      } else {
        rawInput.value = parsedLyrics.map(getPlainLineText).join("\n");
      }

      lastRawText = getNormalizedRawText();
      playBtn.style.display = "block";
      exportBtn.style.display = "block";
      showStatus(`Berhasil import ${parsedLyrics.length} baris! Pilih MP3 lalu klik Play.`);
    } catch {
      showStatus("Gagal membaca file JSON. Pastikan file tidak rusak.", true);
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file);
}

// === Event Listeners ===
window.addEventListener("keydown", (e) => {
  const inPlayMode = !isSyncActive && playbackBar.style.display === "flex";
  const tag = e.target.tagName;

  // Shortcut H untuk sembunyikan/tampilkan mini player
  if (e.code === "KeyH" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (inPlayMode && tag !== "TEXTAREA" && tag !== "INPUT" && tag !== "SELECT") {
      e.preventDefault();
      toggleMiniPlayer(!isPlayerHidden);
    }
    return;
  }

  if (e.code !== "Space") return;

  if (isSyncActive && syncIndex < parsedLyrics.length) {
    e.preventDefault();
    parsedLyrics[syncIndex].sec = Number(player.currentTime.toFixed(2));
    typeLine(syncIndex);
    syncIndex++;

    if (syncIndex < parsedLyrics.length) {
      syncInfo.innerHTML =
        `Baris ${syncIndex}/${parsedLyrics.length} (${player.currentTime.toFixed(1)}s) — Tekan <b>SPASI</b> untuk baris berikutnya`;
    } else {
      syncInfo.innerHTML =
        `Semua baris selesai disinkronkan (${parsedLyrics.length}/${parsedLyrics.length}). Klik <b>✅ Selesai.</b>`;
    }
    return;
  }

  if (inPlayMode && tag !== "TEXTAREA" && tag !== "INPUT" && tag !== "BUTTON") {
    e.preventDefault();
    togglePlayPause();
  }
});

player.addEventListener("loadedmetadata", () => {
  if (Number.isFinite(player.duration) && player.duration > 0) {
    seekBar.max = player.duration;
    totalTimeEl.textContent = formatTime(player.duration);
  }
});

player.addEventListener("play", () => {
  togglePlayBtn.textContent = "⏸ Pause";
});

player.addEventListener("pause", () => {
  togglePlayBtn.textContent = "▶ Play";
});

player.addEventListener("ended", () => {
  togglePlayBtn.textContent = "▶ Play";
});

player.addEventListener("timeupdate", () => {
  if (!isSeeking) {
    seekBar.value = player.currentTime;
    currentTimeEl.textContent = formatTime(player.currentTime);
  }

  if (isSyncActive) return;

  const currentSec = player.currentTime;
  let latestToTrigger = -1;

  parsedLyrics.forEach((item, idx) => {
    if (currentSec >= item.sec && !triggered.has(idx)) {
      triggered.add(idx);
      if (idx > latestToTrigger) {
        if (latestToTrigger !== -1) renderFullLine(latestToTrigger);
        latestToTrigger = idx;
      }
    }
  });

  if (latestToTrigger !== -1) {
    typeLine(latestToTrigger);
  }
});

seekBar.addEventListener("input", () => {
  isSeeking = true;
  currentTimeEl.textContent = formatTime(Number(seekBar.value));
});

seekBar.addEventListener("change", () => {
  const newTime = Number(seekBar.value);
  player.currentTime = newTime;
  syncEditorToTime(newTime, false);
  isSeeking = false;
});
