const editor = document.getElementById("editor");
const player = document.getElementById("player");
const fileInput = document.getElementById("audio-file");
const rawInput = document.getElementById("raw-lyrics");

let parsedLyrics = [];
let triggered = new Set();
let syncIndex = 0;
let isSyncActive = false;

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
  const lines = rawInput.value
    .split("\n")
    .map(l => l.trim())
    .filter(l => l.length > 0);
  if (lines.length === 0) return false;

  // Jika baru pertama kali atau teks berubah, generate struktur baru
  if (parsedLyrics.length !== lines.length) {
    parsedLyrics = lines.map((text, idx) => ({
      sec: idx * 4,
      speed: 35,
      tokens: autoWrapSyntax(text, idx, lines.length)
    }));
  }
  return true;
}

function renderEditor() {
  editor.innerHTML = "";
  parsedLyrics.forEach((line, idx) => {
    const div = document.createElement("div");
    div.className = "line";
    div.id = "line-" + idx;
    div.textContent = line.tokens.map(t => t.text).join("");
    editor.appendChild(div);
  });
}

function focusLine(idx) {
  const lineEl = document.getElementById("line-" + idx);
  if (!lineEl) return;
  document.querySelectorAll(".line").forEach(el => el.classList.remove("active"));
  lineEl.classList.add("active");
  const centerOffset = window.innerHeight * 0.42 - lineEl.offsetTop;
  editor.style.transform = `translate(-50%, ${centerOffset}px)`;
}

function typeLine(idx) {
  const lineObj = parsedLyrics[idx];
  const lineEl = document.getElementById("line-" + idx);
  focusLine(idx);

  document.querySelectorAll(".cursor").forEach(c => c.remove());
  lineEl.innerHTML = "";

  const cursor = document.createElement("span");
  cursor.className = "cursor";
  lineEl.appendChild(cursor);

  let charQueue = [];
  lineObj.tokens.forEach(t => {
    for (let ch of t.text) charQueue.push({ ch, cls: t.cls });
  });

  let i = 0;
  const timer = setInterval(() => {
    if (i < charQueue.length) {
      const span = document.createElement("span");
      if (charQueue[i].cls) span.className = charQueue[i].cls;
      span.textContent = charQueue[i].ch;
      lineEl.insertBefore(span, cursor);
      i++;
    } else {
      clearInterval(timer);
    }
  }, lineObj.speed);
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

  renderEditor();
  triggered.clear();
  syncIndex = 0;
  isSyncActive = syncMode;

  document.getElementById("controls").style.display = "none";
  document.getElementById("sync-panel").style.display = syncMode ? "block" : "none";

  player.src = URL.createObjectURL(fileInput.files[0]);
  player.currentTime = 0;
  focusLine(0);
  player.play();
}

window.addEventListener("keydown", (e) => {
  if (isSyncActive && e.code === "Space" && syncIndex < parsedLyrics.length) {
    e.preventDefault();
    parsedLyrics[syncIndex].sec = Number(player.currentTime.toFixed(2));
    typeLine(syncIndex);
    syncIndex++;
    document.getElementById("sync-info").innerHTML =
      `Baris ${syncIndex}/${parsedLyrics.length} (${player.currentTime.toFixed(1)}s) — Tekan <b>SPASI</b> untuk baris berikutnya`;
  }
});

player.addEventListener("timeupdate", () => {
  if (isSyncActive) return;
  const currentSec = player.currentTime;
  parsedLyrics.forEach((item, idx) => {
    if (currentSec >= item.sec && !triggered.has(idx)) {
      triggered.add(idx);
      typeLine(idx);
    }
  });
});

function finishSync() {
  isSyncActive = false;
  player.pause();
  document.getElementById("sync-panel").style.display = "none";
  document.getElementById("controls").style.display = "block";
  document.getElementById("play-btn").style.display = "block";
  alert("Sinkronisasi tersimpan di sesi ini! ");
}
