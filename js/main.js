// =========================
// 全局变量
// =========================
let songs = [];

let currentIndex = -1;

let isShuffle = false;

let isRepeat = true;

// Request tokens prevent stale asynchronous work from overwriting the active song.
let songRequestToken = 0;
let lyricsRequestToken = 0;
let statusTimer = null;
let shuffleHistory = [];
let shuffleHistoryPosition = -1;
let syncedLyrics = [];
let activeLyricIndex = -1;
let syncedLyricElements = [];

function showPlayerStatus(message, isError = false) {
    let status = document.getElementById("playerStatus");
    if (!status) {
        status = document.createElement("div");
        status.id = "playerStatus";
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        Object.assign(status.style, {
            position: "fixed",
            top: "16px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: "9999",
            maxWidth: "min(92vw, 560px)",
            padding: "10px 16px",
            borderRadius: "12px",
            color: "#fff",
            background: "rgba(8, 20, 30, 0.94)",
            border: "1px solid rgba(255,255,255,0.16)",
            boxShadow: "0 8px 28px rgba(0,0,0,0.28)",
            fontSize: "14px",
            lineHeight: "1.5",
            textAlign: "center",
            display: "none"
        });
        document.body.appendChild(status);
    }

    status.textContent = message;
    status.style.borderColor = isError
        ? "rgba(255,110,110,0.65)"
        : "rgba(120,220,190,0.45)";
    status.style.display = "block";

    if (statusTimer !== null) {
        window.clearTimeout(statusTimer);
    }
    statusTimer = window.setTimeout(() => {
        status.style.display = "none";
        statusTimer = null;
    }, isError ? 6000 : 3200);
}

function createSongCard(song) {
    const card = document.createElement("div");
    card.className = "song-card";
    card.addEventListener("click", () => playSong(song.id));

    const image = document.createElement("img");
    image.loading = "lazy";
    image.alt = song.title + " cover";
    image.src = song.cover;

    const overlay = document.createElement("div");
    overlay.className = "card-overlay";

    const playCircle = document.createElement("div");
    playCircle.className = "play-circle";

    const icon = document.createElement("i");
    icon.className = "fas fa-play";
    icon.setAttribute("aria-hidden", "true");
    playCircle.appendChild(icon);
    overlay.appendChild(playCircle);

    const info = document.createElement("div");
    info.className = "song-info";

    const title = document.createElement("h3");
    title.textContent = song.title;

    const artist = document.createElement("p");
    artist.textContent = song.artist;

    info.append(title, artist);
    card.append(image, overlay, info);
    return card;
}


// =========================
// DOM
// =========================
const categoryContainer =
    document.getElementById("categoryContainer");

const genreList =
    document.getElementById("genreList");

const searchInput =
    document.getElementById("searchInput");

const playBtn =
    document.getElementById("playBtn");

const prevBtn =
    document.getElementById("prevBtn");

const nextBtn =
    document.getElementById("nextBtn");

const shuffleBtn =
    document.getElementById("shuffleBtn");

const repeatBtn =
    document.getElementById("repeatBtn");

const muteBtn =
    document.getElementById("muteBtn");

const volumeBar =
    document.getElementById("volumeBar");

const progressBar =
    document.getElementById("progressBar");

const currentTime =
    document.getElementById("currentTime");

const duration =
    document.getElementById("duration");

const playerCover =
    document.getElementById("playerCover");

const playerTitle =
    document.getElementById("playerTitle");

const playerArtist =
    document.getElementById("playerArtist");

const bottomPlayer =
    document.getElementById("bottomPlayer");

const audio =
    document.getElementById("audioPlayer");


const lyricsPage =
	document.getElementById("lyricsPage");

const lyricsCover =
	document.getElementById("lyricsCover");

const lyricsTitle =
	document.getElementById("lyricsTitle");

const lyricsArtist =
	document.getElementById("lyricsArtist");
	
const lyricsGenre =
	document.getElementById("lyricsGenre");

const lyricsText =
	document.getElementById("lyricsText");

const lyricsScroller =
    document.querySelector(".lyrics-right");

const closeLyrics =
	document.getElementById("closeLyrics");
	
// =========================
// 手机歌词页组件
// =========================
const mobileLyricProgress =
	document.getElementById("mobileLyricProgress");
	
const mobileCurrentTime = 
	document.getElementById("mobileCurrentTime");

const mobileDuration =
	document.getElementById("mobileDuration");

const shareBtn =
	document.getElementById("shareBtn");

const lyricPlayBtn =
	document.getElementById("lyricPlayBtn");

const lyricNextBtn =
	document.getElementById("lyricNextBtn");
	


// =========================
// Logo 点击刷新
// =========================
document.getElementById("logoBtn")
.onclick = ()=>{
    location.reload();
};

// =========================
// 打开歌词页面
// =========================
document
.querySelector(".player-left")
.addEventListener("click",()=>{

    if(!audio.src) return;

    lyricsPage.classList.add("show");

});


// =========================
// 关闭歌词页面
// =========================
closeLyrics.onclick = ()=>{

    lyricsPage.classList.remove("show");

};


// =========================
// 加载歌曲
// =========================
async function loadSongs() {
    try {
        const response = await fetch("./data/playlist.json?v=" + Date.now(), {
            cache: "no-store"
        });
        if (!response.ok) {
            throw new Error("播放列表请求失败：" + response.status);
        }

        const data = await response.json();
        if (!data || !Array.isArray(data.songs)) {
            throw new Error("播放列表格式无效：缺少 songs 数组");
        }

        const ids = new Set();
        const validSongs = data.songs.every(song => {
            if (!song || !Number.isSafeInteger(song.id) || ids.has(song.id)) {
                return false;
            }
            ids.add(song.id);
            return ["title", "artist", "genre", "src", "cover", "lyric"]
                .every(key => typeof song[key] === "string" && song[key].trim() !== "");
        });

        if (!validSongs || data.songs.length === 0) {
            throw new Error("播放列表包含空字段、重复 ID 或无效歌曲");
        }

        songs = data.songs;
        renderGenres();
        renderCategorySongs();
        bindSearch();
    } catch (error) {
        console.error("加载播放列表失败", error);
        showPlayerStatus("歌曲列表加载失败，请刷新页面或检查网络连接。", true);
    }
}

loadSongs();

// =========================
// 加载歌词（安全文本渲染，并忽略过期请求）
// =========================
function renderLyricLines(lines, isSynced) {
    const fragment = document.createDocumentFragment();
    const lyricElements = [];
    lines.forEach((line, index) => {
        const paragraph = document.createElement("p");
        paragraph.className = isSynced ? "lyric-line" : "lyric-line lyric-static";
        paragraph.textContent = line;
        if (isSynced) {
            paragraph.dataset.lyricIndex = String(index);
            lyricElements.push(paragraph);
        }
        fragment.appendChild(paragraph);
    });
    lyricsText.replaceChildren(fragment);
    syncedLyricElements = lyricElements;
    lyricsText.classList.toggle("has-synced-lyrics", isSynced);
}

async function loadLyrics(path, requestToken, syncPath) {
    const lyricToken = ++lyricsRequestToken;
    syncedLyrics = [];
    activeLyricIndex = -1;
    syncedLyricElements = [];
    lyricsText.classList.remove("has-synced-lyrics");
    lyricsText.textContent = "歌词加载中…";

    const isCurrentRequest = () =>
        requestToken === songRequestToken && lyricToken === lyricsRequestToken;

    if (syncPath) {
        try {
            const lrcResponse = await fetch(syncPath);
            if (!isCurrentRequest()) {
                return;
            }
            if (lrcResponse.ok) {
                const lrcContent = await lrcResponse.text();
                if (!isCurrentRequest()) {
                    return;
                }
                const parsed = window.JensenLyrics.parseLrc(lrcContent);
                if (parsed.length > 0) {
                    syncedLyrics = parsed;
                    renderLyricLines(parsed.map(item => item.text), true);
                    updateSyncedLyrics(true);
                    return;
                }
            }
        } catch (error) {
            if (!isCurrentRequest()) {
                return;
            }
            console.warn("同步歌词暂不可用，回退到 TXT 歌词。", error);
        }
    }

    try {
        const response = await fetch(path);
        if (!response.ok) {
            throw new Error("歌词请求失败：" + response.status);
        }

        const lyricContent = await response.text();
        if (!isCurrentRequest()) {
            return;
        }

        renderLyricLines(lyricContent.split(/\r?\n/), false);
    } catch (error) {
        if (!isCurrentRequest()) {
            return;
        }
        console.warn("歌词加载失败", error);
        syncedLyrics = [];
        activeLyricIndex = -1;
        lyricsText.classList.remove("has-synced-lyrics");
        lyricsText.textContent = "暂无歌词";
    }
}

function updateSyncedLyrics(forceScroll = false) {
    if (syncedLyrics.length === 0 || !window.JensenLyrics) {
        return;
    }

    const nextIndex = window.JensenLyrics.findCurrentIndex(
        syncedLyrics,
        audio.currentTime
    );
    const previousIndex = activeLyricIndex;
    const lineChanged = nextIndex !== previousIndex;

    if (!lineChanged && !forceScroll) {
        return;
    }

    // Update only the two affected rows instead of querying and touching every
    // lyric node on each line change.
    if (lineChanged) {
        const previousLine = syncedLyricElements[previousIndex];
        if (previousLine) {
            previousLine.classList.remove("active");
            previousLine.removeAttribute("aria-current");
        }

        const nextLine = syncedLyricElements[nextIndex];
        if (nextLine) {
            nextLine.classList.add("active");
            nextLine.setAttribute("aria-current", "true");
        }
        activeLyricIndex = nextIndex;
    }

    if (nextIndex < 0 || !lyricsScroller) {
        return;
    }

    const activeLine = syncedLyricElements[nextIndex];
    if (!activeLine) {
        return;
    }

    const scrollerRect = lyricsScroller.getBoundingClientRect();
    const lineRect = activeLine.getBoundingClientRect();
    const targetTop = Math.max(0,
        lyricsScroller.scrollTop +
        lineRect.top - scrollerRect.top -
        (lyricsScroller.clientHeight / 2) +
        (lineRect.height / 2)
    );

    // Avoid restarting a native smooth-scroll animation for negligible changes.
    if (Math.abs(targetTop - lyricsScroller.scrollTop) < 4) {
        return;
    }

    const reduceMotion = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lyricsScroller.scrollTo({
        top: targetTop,
        behavior: forceScroll || reduceMotion ? "auto" : "smooth"
    });
}

// =========================
// 左侧分类
// =========================
function renderGenres() {
    const genres = new Map();
    songs.forEach(song => {
        if (!genres.has(song.genre)) {
            genres.set(song.genre, []);
        }
        genres.get(song.genre).push(song);
    });

    genreList.replaceChildren();

    for (const [genre, genreSongs] of genres) {
        const section = document.createElement("div");
        section.className = "genre-item";

        const header = document.createElement("div");
        header.className = "genre-header";
        header.textContent = genre;

        const list = document.createElement("div");
        list.className = "genre-songs";

        genreSongs.forEach(song => {
            const item = document.createElement("div");
            item.className = "genre-song";
            item.textContent = song.title;
            item.addEventListener("click", () => playSong(song.id));
            list.appendChild(item);
        });

        header.addEventListener("click", () => {
            list.style.display = list.style.display === "block" ? "none" : "block";
        });

        section.append(header, list);
        genreList.appendChild(section);
    }
}

// =========================
// 渲染右侧分类歌曲
// =========================
function renderCategorySongs() {
    const genres = new Map();
    songs.forEach(song => {
        if (!genres.has(song.genre)) {
            genres.set(song.genre, []);
        }
        genres.get(song.genre).push(song);
    });

    categoryContainer.replaceChildren();
    let first = true;

    for (const [genre, genreSongs] of genres) {
        const block = document.createElement("div");
        block.className = "category-block";

        const heading = document.createElement("div");
        heading.className = "category-title";

        const title = document.createElement("h2");
        title.textContent = genre;

        const chevron = document.createElement("i");
        chevron.className = "fas fa-chevron-down";
        chevron.setAttribute("aria-hidden", "true");
        heading.append(title, chevron);

        const grid = document.createElement("div");
        grid.className = "song-grid";
        grid.style.display = first ? "grid" : "none";

        genreSongs.forEach(song => grid.appendChild(createSongCard(song)));

        heading.addEventListener("click", () => {
            grid.style.display = grid.style.display === "grid" ? "none" : "grid";
        });

        block.append(heading, grid);
        categoryContainer.appendChild(block);
        first = false;
    }
}

// =========================
// 播放歌曲
// =========================
async function playSong(id, options = {}) {
    const nextIndex = songs.findIndex(song => song.id === id);
    if (nextIndex < 0) {
        showPlayerStatus("找不到这首歌曲，请刷新歌曲列表。", true);
        return;
    }

    if (!options.fromHistory && currentIndex !== nextIndex) {
        if (shuffleHistoryPosition < shuffleHistory.length - 1) {
            shuffleHistory = shuffleHistory.slice(0, shuffleHistoryPosition + 1);
        }
        shuffleHistory.push(nextIndex);
        shuffleHistoryPosition = shuffleHistory.length - 1;
    }

    const requestToken = ++songRequestToken;
    currentIndex = nextIndex;
    const song = songs[currentIndex];

    syncedLyrics = [];
    activeLyricIndex = -1;
    syncedLyricElements = [];

    try {
        audio.pause();
        audio.src = song.src;
        audio.load();

        playerCover.src = song.cover;
        playerCover.alt = song.title + " cover";
        playerTitle.textContent = song.title;
        playerArtist.textContent = song.artist;

        lyricsCover.src = song.cover;
        lyricsCover.alt = song.title + " cover";
        lyricsTitle.textContent = song.title;
        lyricsArtist.textContent = song.artist;
        lyricsGenre.textContent = song.genre || "";

        bottomPlayer.classList.add("show");
        progressBar.value = 0;
        mobileLyricProgress.value = 0;
        currentTime.textContent = "00:00";
        mobileCurrentTime.textContent = "00:00";
        duration.textContent = "00:00";
        mobileDuration.textContent = "00:00";

        loadLyrics(song.lyric, requestToken, song.lyricSync);

        await audio.play();
        if (requestToken === songRequestToken) {
            updatePlayButtons();
        }
    } catch (error) {
        if (requestToken !== songRequestToken) {
            return;
        }
        console.error("播放失败", error);
        updatePlayButtons();
        if (error && error.name === "NotAllowedError") {
            showPlayerStatus("浏览器阻止了自动播放，请再按一次播放按钮。", true);
        } else {
            showPlayerStatus("无法播放这首歌曲，请检查音频文件或网络连接。", true);
        }
    }
}

function getAdjacentSongIndex(direction) {
    if (songs.length === 0) {
        return -1;
    }

    if (currentIndex < 0) {
        return direction > 0 ? 0 : songs.length - 1;
    }

    if (isShuffle && songs.length > 1) {
        const candidates = songs.map((song, index) => index).filter(index => index !== currentIndex);
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    return (currentIndex + direction + songs.length) % songs.length;
}

function playAdjacentSong(direction) {
    if (isShuffle && direction < 0 && shuffleHistoryPosition > 0) {
        shuffleHistoryPosition -= 1;
        playSong(songs[shuffleHistory[shuffleHistoryPosition]].id, { fromHistory: true });
        return;
    }

    if (isShuffle && direction > 0 && shuffleHistoryPosition < shuffleHistory.length - 1) {
        shuffleHistoryPosition += 1;
        playSong(songs[shuffleHistory[shuffleHistoryPosition]].id, { fromHistory: true });
        return;
    }

    const index = getAdjacentSongIndex(direction);
    if (index >= 0) {
        playSong(songs[index].id);
    }
}

// =========================
// 播放暂停
// =========================
playBtn.onclick = async () => {
    if (!audio.src) {
        if (songs.length > 0) {
            await playSong(songs[0].id);
        }
        return;
    }

    try {
        if (audio.paused) {
            await audio.play();
        } else {
            audio.pause();
        }
        updatePlayButtons();
    } catch (error) {
        console.error("切换播放状态失败", error);
        showPlayerStatus("播放操作失败，请稍后重试。", true);
    }
};

// =========================
// 上一首 / 下一首
// =========================
prevBtn.onclick = () => playAdjacentSong(-1);
nextBtn.onclick = () => playAdjacentSong(1);

// =========================
// 自动播放下一首（保留原有开关行为）
// =========================
audio.onended = () => {
    if (isRepeat) {
        playAdjacentSong(1);
    } else {
        updatePlayButtons();
    }
};

// =========================
// 随机播放
// =========================
shuffleBtn.onclick = ()=>{

    isShuffle = !isShuffle;


    shuffleBtn.style.background =
        isShuffle
        ?
        "rgba(0,255,180,0.25)"
        :
        "rgba(255,255,255,0.08)";
};


// =========================
// 顺序播放
// =========================
repeatBtn.onclick = ()=>{

    isRepeat = !isRepeat;


    repeatBtn.style.background =
        isRepeat
        ?
        "rgba(0,255,180,0.25)"
        :
        "rgba(255,255,255,0.08)";
};


// =========================
// 音量
// =========================
volumeBar.addEventListener("input",e=>{

    audio.volume = e.target.value;
});


// =========================
// 静音
// =========================
muteBtn.onclick = ()=>{

    audio.muted = !audio.muted;


    muteBtn.innerHTML = audio.muted
        ?
        `<i class="fas fa-volume-mute"></i>`
        :
        `<i class="fas fa-volume-up"></i>`;
};

// =========================
// 监听播放状态
// =========================
audio.addEventListener("play",updatePlayButtons);

audio.addEventListener("pause", updatePlayButtons);
audio.addEventListener("waiting", () => showPlayerStatus("正在缓冲音频…"));
audio.addEventListener("stalled", () => showPlayerStatus("网络传输暂时停滞，正在尝试恢复。", true));
audio.addEventListener("canplay", () => {
    if (!audio.paused) {
        updatePlayButtons();
    }
});
audio.addEventListener("error", () => {
    if (audio.currentSrc) {
        const code = audio.error ? audio.error.code : 0;
        console.error("音频加载错误，MediaError code:", code);
        updatePlayButtons();
        showPlayerStatus("音频加载失败，请检查该歌曲文件是否可访问。", true);
    }
});


// =========================
// 歌曲刚加载时显示正确时间
// =========================

audio.addEventListener(
"loadedmetadata",
()=>{

    mobileCurrentTime.textContent =
    "00:00";

    mobileDuration.textContent =
    "-"
    +
    formatTime(
        audio.duration
    );
});

// =========================
// 时间更新
// =========================
audio.addEventListener(
"timeupdate",
()=>{

    const progress =
    audio.duration
    ?
    (
        audio.currentTime
        /
        audio.duration
    ) * 100
    :
    0;

    progressBar.value =
    progress;

    mobileLyricProgress.value =
    progress;

    // 当前时间
    const current =
    formatTime(
        audio.currentTime
    );

    // 总时长
    const total =
    formatTime(
        audio.duration || 0
    );

    // 剩余时间
    const remain =
    formatTime(
        Math.max(
            0,
            (audio.duration || 0)
            -
            audio.currentTime
        )
    );

    // 主播放器
    currentTime.textContent =
    current;

    duration.textContent =
    total;

    // 手机歌词页
    mobileCurrentTime.textContent =
    current;

    mobileDuration.textContent =
    "-" + remain;

    updateSyncedLyrics();
});

audio.addEventListener("seeked", () => {
    updateSyncedLyrics(true);
});


// =========================
// 拖动进度
// =========================
progressBar.addEventListener("input", event => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(event.target.value) / 100) * audio.duration;
    }
});


// =========================
// 同步播放按钮状态
// =========================

function updatePlayButtons(){

    const icon =
    audio.paused
    ?
    `<i class="fas fa-play"></i>`
    :
    `<i class="fas fa-pause"></i>`;

    playBtn.innerHTML = icon;

    lyricPlayBtn.innerHTML = icon;
}


// =========================
// 时间格式
// =========================
function formatTime(time){

    if(!time || isNaN(time))
        return "00:00";

    const hour =
    Math.floor(time / 3600);

    const min =
    Math.floor(
        (time % 3600)
        / 60
    );

    const sec =
    Math.floor(time % 60);

    if(hour > 0){

        return `${hour}:${
            min.toString()
            .padStart(2,'0')
        }:${
            sec.toString()
            .padStart(2,'0')
        }`;
    }

    return `${
        min.toString()
        .padStart(2,'0')
    }:${
        sec.toString()
        .padStart(2,'0')
    }`;
}


// =========================
// 分享弹窗
// =========================

function showShareDialog(url){

    const result =
    confirm(
        "歌曲在线播放地址：\n\n"
        +
        url
        +
        "\n\n点击【确定】复制链接"
    );

    if(result){

        navigator.clipboard
        .writeText(url)
        .then(()=>{

            alert(
                "链接已复制到剪贴板"
            );

        })
        .catch(()=>{

            alert(
                "复制失败，请手动复制"
            );
        });
    }
}

// =========================
// 搜索
// =========================
function bindSearch() {
    if (!searchInput) {
        return;
    }

    searchInput.addEventListener("input", event => {
        const key = event.target.value.trim().toLocaleLowerCase();
        const filtered = songs.filter(song =>
            song.title.toLocaleLowerCase().includes(key) ||
            song.artist.toLocaleLowerCase().includes(key)
        );
        renderSearchResult(filtered);
    });
}

// =========================
// 搜索结果（复用安全歌曲卡片渲染）
// =========================
function renderSearchResult(list) {
    categoryContainer.replaceChildren();

    const grid = document.createElement("div");
    grid.className = "song-grid";

    if (list.length === 0) {
        const empty = document.createElement("p");
        empty.className = "search-empty";
        empty.textContent = "没有找到匹配的歌曲";
        categoryContainer.appendChild(empty);
        return;
    }

    list.forEach(song => grid.appendChild(createSongCard(song)));
    categoryContainer.appendChild(grid);
}

// =========================
// 注册 PWA
// =========================
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js")
            .then(() => console.log("PWA 已启动"))
            .catch(error => console.warn("PWA 注册失败", error));
    });
}

// =========================
// 手机歌词页拖动进度
// =========================
mobileLyricProgress
.addEventListener(
"input",
e=>{

    if(!audio.duration)
        return;

    if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
        return;
    }

    audio.currentTime = (Number(e.target.value) / 100) * audio.duration;
});

// =========================
// 手机歌词页播放按钮
// =========================

lyricPlayBtn.onclick = async () => {
    try {
        if (audio.paused) {
            await audio.play();
        } else {
            audio.pause();
        }
        updatePlayButtons();
    } catch (error) {
        console.error("歌词页播放操作失败", error);
        showPlayerStatus("播放操作失败，请稍后重试。", true);
    }
};

// =========================
// 手机歌词页下一首
// =========================

lyricNextBtn.onclick = () => playAdjacentSong(1);


// =========================
// 分享按钮
// =========================
shareBtn.onclick = ()=>{

    if(currentIndex < 0)
        return;

    const song =
    songs[currentIndex];

    // 提取文件名
    const fileName =
    song.src
        .split("/")
        .pop();

    // 拼接CDN地址
    const onlineUrl =
    "https://cdn.jsdelivr.net/gh/Jensen-Lone/jensen-lone.github.io@main/music/"
    +
    fileName;

    showShareDialog(onlineUrl);
};

