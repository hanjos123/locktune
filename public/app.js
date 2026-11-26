/**
 * LockTune Web - Core Player Logic
 * Dual Engine: Direct Stream (yt-dlp in-memory chunks) + YouTube IFrame API
 * Background Playback with MediaSession API
 * Full Playlist Caching & Playback Position Resume
 */

// State
let playbackEngine = 'direct'; // 'direct' (No ads, zero-disk) | 'iframe' (YouTube embed)
let ytPlayer = null;
let isYtReady = false;

// Dual-Audio Elements for Direct Stream & Seamless Studio Crossfade
const audioPrimary = document.getElementById('html5Audio');
const audioSecondary = document.getElementById('html5AudioSecondary');
let currentAudio = audioPrimary;
let pendingAudio = audioSecondary;
let html5Audio = currentAudio; // Dynamic pointer for existing references

// Crossfade state & settings
const CROSSFADE_OPTIONS = [3, 5, 8, 0, 2]; // In seconds (0 = Tắt)
let crossfadeDuration = parseInt(localStorage.getItem('locktune_crossfade_sec') ?? '3', 10);
if (isNaN(crossfadeDuration) || !CROSSFADE_OPTIONS.includes(crossfadeDuration)) {
  crossfadeDuration = 3;
}
let isCrossfading = false;
let crossfadeRaf = null;

// Playlist state
let currentPlaylistId = null;
let playlistTracks = []; // [{ id, title, artist, duration, thumbnail }]
let currentIndex = -1;
let isPlaying = false;
let isShuffle = false;
let repeatMode = 'OFF'; // 'OFF' | 'ALL' | 'ONE'
let isDraggingProgress = false;
let progressUpdateInterval = null;
let lastStateSaveTime = 0;

// DOM Elements
const engineStreamBtn = document.getElementById('engineStreamBtn');
const engineYtBtn = document.getElementById('engineYtBtn');

const inputCard = document.getElementById('inputCard');
const toggleInputCardBtn = document.getElementById('toggleInputCardBtn');
const toggleInputText = document.getElementById('toggleInputText');

const playlistForm = document.getElementById('playlistForm');
const playlistUrlInput = document.getElementById('playlistUrlInput');
const pasteBtn = document.getElementById('pasteBtn');
const loadBtn = document.getElementById('loadBtn');
const playerStatusBadge = document.getElementById('playerStatusBadge');
const playerStatusText = document.getElementById('playerStatusText');

const resumeBar = document.getElementById('resumeBar');
const resumeTitle = document.getElementById('resumeTitle');
const resumeSubtitle = document.getElementById('resumeSubtitle');
const resumePlayBtn = document.getElementById('resumePlayBtn');
const resumeDismissBtn = document.getElementById('resumeDismissBtn');

const albumArt = document.getElementById('albumArt');
const artFrame = document.getElementById('artFrame');
const videoOverlay = document.getElementById('videoOverlay');
const soundWaves = document.getElementById('soundWaves');
const ambientGlow = document.getElementById('ambientGlow');
const modeArtBtn = document.getElementById('modeArtBtn');
const modeVideoBtn = document.getElementById('modeVideoBtn');

const trackTitle = document.getElementById('trackTitle');
const trackArtist = document.getElementById('trackArtist');

const progressBarContainer = document.getElementById('progressBarContainer');
const progressFill = document.getElementById('progressFill');
const progressThumb = document.getElementById('progressThumb');
const currentTimeEl = document.getElementById('currentTime');
const totalDurationEl = document.getElementById('totalDuration');

const playBtn = document.getElementById('playBtn');
const playIcon = document.getElementById('playIcon');
const pauseIcon = document.getElementById('pauseIcon');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const seekBackBtn = document.getElementById('seekBackBtn');
const seekForwardBtn = document.getElementById('seekForwardBtn');
const shuffleBtn = document.getElementById('shuffleBtn');
const repeatBtn = document.getElementById('repeatBtn');

const muteBtn = document.getElementById('muteBtn');
const volHighIcon = document.getElementById('volHighIcon');
const volMuteIcon = document.getElementById('volMuteIcon');
const volumeSlider = document.getElementById('volumeSlider');
const saveCurrentPlaylistBtn = document.getElementById('saveCurrentPlaylistBtn');
const shareBtn = document.getElementById('shareBtn');
const crossfadeBtn = document.getElementById('crossfadeBtn');
const crossfadeBadge = document.getElementById('crossfadeBadge');

const queueCount = document.getElementById('queueCount');
const queueCountBadge = document.getElementById('queueCountBadge');
const clearQueueBtn = document.getElementById('clearQueueBtn');
const queueList = document.getElementById('queueList');
const savedRow = document.getElementById('savedRow');
const savedChips = document.getElementById('savedChips');

// Right Tabs Elements (Danh sách phát & Lời bài hát)
const tabQueueBtn = document.getElementById('tabQueueBtn');
const tabLyricsBtn = document.getElementById('tabLyricsBtn');
const panelQueue = document.getElementById('panelQueue');
const panelLyrics = document.getElementById('panelLyrics');
const lyricsStatusDot = document.getElementById('lyricsStatusDot');

// Lyrics State & Elements (Declared at the top to prevent TDZ ReferenceError on session restore)
let currentParsedLyrics = [];
let currentActiveLyricIndex = -1;
let lyricsAbortController = null;
let lyricsOffsetSeconds = parseFloat(localStorage.getItem('locktune_lyrics_offset') || '0');
let lyricsAnimFrame = null;
let isUserScrollingLyrics = false;
let userLyricsScrollTimeout = null;

const lyricsCard = document.getElementById('lyricsCard');
const lyricsToggleBtn = document.getElementById('lyricsToggleBtn');
const refreshLyricsBtn = document.getElementById('refreshLyricsBtn');
const lyricsBadge = document.getElementById('lyricsBadge');
const lyricsLoading = document.getElementById('lyricsLoading');
const lyricsContainer = document.getElementById('lyricsContainer');
const lyricsEmpty = document.getElementById('lyricsEmpty');
const lyricsOffsetVal = document.getElementById('lyricsOffsetVal');
const lyricsOffsetMinusBtn = document.getElementById('lyricsOffsetMinusBtn');
const lyricsOffsetPlusBtn = document.getElementById('lyricsOffsetPlusBtn');

function updateQueueCountDisplay(count) {
  if (queueCount) queueCount.textContent = `${count} bài hát`;
  if (queueCountBadge) queueCountBadge.textContent = count;
}
// ==========================================
function setInputCardCollapsed(collapsed) {
  if (!inputCard) return;
  if (collapsed) {
    inputCard.classList.add('is-collapsed');
    if (toggleInputText) toggleInputText.textContent = 'Đổi Playlist';
  } else {
    inputCard.classList.remove('is-collapsed');
    if (toggleInputText) toggleInputText.textContent = 'Đóng lại';
    if (playlistUrlInput) {
      setTimeout(() => playlistUrlInput.focus(), 120);
    }
  }
}

if (toggleInputCardBtn) {
  toggleInputCardBtn.addEventListener('click', () => {
    if (!inputCard) return;
    const isCurrentlyCollapsed = inputCard.classList.contains('is-collapsed');
    setInputCardCollapsed(!isCurrentlyCollapsed);
  });
}

// Optional Engine Switcher (if present in DOM)
if (engineStreamBtn) {
  engineStreamBtn.addEventListener('click', () => {
    if (playbackEngine === 'direct') return;
    playbackEngine = 'direct';
    engineStreamBtn.classList.add('active');
    if (engineYtBtn) engineYtBtn.classList.remove('active');
    showToast('Đã chuyển sang chế độ: ⚡ Direct Stream (Không quảng cáo)', 'success');

    if (ytPlayer && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
    if (videoOverlay) videoOverlay.classList.remove('active');

    if (currentIndex >= 0 && playlistTracks[currentIndex]) {
      playDirectTrack(currentIndex);
    }
  });
}

if (engineYtBtn) {
  engineYtBtn.addEventListener('click', () => {
    if (playbackEngine === 'iframe') return;
    playbackEngine = 'iframe';
    engineYtBtn.classList.add('active');
    if (engineStreamBtn) engineStreamBtn.classList.remove('active');
    showToast('Đã chuyển sang chế độ: 🎬 YouTube IFrame', 'info');

    html5Audio.pause();

    if (currentIndex >= 0 && playlistTracks[currentIndex]) {
      playIFrameTrack(playlistTracks[currentIndex].id);
    }
  });
}

// ==========================================
// 2. Dual-Audio Engine & Studio Crossfade
// ==========================================
function bindAudioEvents(audioEl) {
  audioEl.addEventListener('playing', () => {
    if (audioEl !== currentAudio) return;
    isPlaying = true;
    document.body.classList.add('is-playing');
    updatePlayPauseUI(true);
    updateStatus('Đang phát (Không QC)', true);
    soundWaves.classList.add('active');
    startLyricsAnimation();
    if (resumeBar) resumeBar.style.display = 'none';

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
    updateMediaSessionPosition(true);
  });

  audioEl.addEventListener('pause', () => {
    if (audioEl !== currentAudio || isCrossfading) return;
    isPlaying = false;
    document.body.classList.remove('is-playing');
    updatePlayPauseUI(false);
    updateStatus('Tạm dừng', false);
    soundWaves.classList.remove('active');
    stopLyricsAnimation();
    saveCurrentPlaybackState();

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    updateMediaSessionPosition(true);
  });

  audioEl.addEventListener('waiting', () => {
    if (audioEl !== currentAudio || isCrossfading) return;
    updateStatus('Đang tải luồng nhạc...', true);
  });

  audioEl.addEventListener('timeupdate', () => {
    if (playbackEngine !== 'direct' || isDraggingProgress) return;
    if (audioEl !== currentAudio) return;

    const current = audioEl.currentTime || 0;
    const total = audioEl.duration || (playlistTracks[currentIndex]?.duration || 0);

    currentTimeEl.textContent = formatTime(current);
    totalDurationEl.textContent = formatTime(total);

    if (total > 0) {
      const pct = Math.min((current / total) * 100, 100);
      progressFill.style.width = `${pct}%`;
      progressThumb.style.left = `${pct}%`;
    }

    syncLyrics(current);
    updateMediaSessionPosition();
    saveCurrentPlaybackState();

    // Tự động kích hoạt hiệu ứng Crossfade khi bài hát gần kết thúc
    if (crossfadeDuration > 0 && !isCrossfading && isPlaying && total > 15) {
      const remaining = total - current;
      if (remaining <= crossfadeDuration && remaining > 0.25) {
        triggerNaturalCrossfade();
      }
    }
  });

  audioEl.addEventListener('ended', () => {
    if (audioEl !== currentAudio) return;
    if (isCrossfading) return; // Đã được xử lý bởi Crossfade engine

    if (repeatMode === 'ONE') {
      audioEl.currentTime = 0;
      audioEl.play().catch(e => console.warn('Repeat play error:', e));
    } else {
      playNextTrack();
    }
  });

  audioEl.addEventListener('error', async (e) => {
    if (audioEl !== currentAudio) return;
    console.warn('HTML5 Audio Stream Error, đang thử link dự phòng Piped...', e);
    const track = playlistTracks[currentIndex];
    if (track) {
      const cdnUrl = await getDirectAudioStream(track.id);
      if (cdnUrl && audioEl.src !== cdnUrl) {
        audioEl.src = cdnUrl;
        audioEl.play().catch(err => console.error('Fallback play failed:', err));
        return;
      }
    }
    showToast('Lỗi tải bài hát, tự động chuyển bài...', 'error');
    setTimeout(() => playNextTrack(), 1500);
  });
}

// Hàm lấy link stream trực tiếp từ mạng lưới Piped API khi máy chủ bị nghẽn
async function getDirectAudioStream(videoId) {
  const instances = [
    `https://pipedapi.kavin.rocks/streams/${videoId}`,
    `https://api.piped.privacy.com.de/streams/${videoId}`,
    `https://pipedapi.leptons.xyz/streams/${videoId}`,
    `https://pipedapi.moomoo.me/streams/${videoId}`
  ];
  for (const url of instances) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data.audioStreams) && data.audioStreams.length > 0) {
        const audio = data.audioStreams.find(s => s.format === 'M4A' || s.mimeType?.includes('audio/mp4')) || data.audioStreams[0];
        if (audio && audio.url) {
          return audio.url;
        }
      }
    } catch (_) {}
  }
  return null;
}

// Gắn bộ lắng nghe sự kiện cho cả 2 kênh âm thanh A & B
if (audioPrimary) bindAudioEvents(audioPrimary);
if (audioSecondary) bindAudioEvents(audioSecondary);

function cancelActiveCrossfade() {
  if (crossfadeRaf) {
    cancelAnimationFrame(crossfadeRaf);
    crossfadeRaf = null;
  }
  isCrossfading = false;
  try {
    const userVol = (parseInt(volumeSlider?.value, 10) || 80) / 100;
    if (currentAudio) currentAudio.volume = userVol;
    if (pendingAudio) {
      pendingAudio.pause();
      pendingAudio.currentTime = 0;
      pendingAudio.removeAttribute('src');
      pendingAudio.load();
    }
  } catch (_) {}
}

function triggerNaturalCrossfade() {
  if (isCrossfading || playbackEngine !== 'direct' || playlistTracks.length === 0) return;

  let nextIdx = currentIndex + 1;
  if (repeatMode === 'ONE') {
    nextIdx = currentIndex;
  } else if (isShuffle) {
    nextIdx = Math.floor(Math.random() * playlistTracks.length);
  } else if (nextIdx >= playlistTracks.length) {
    if (repeatMode === 'ALL') {
      nextIdx = 0;
    } else {
      return; // Cuối playlist, để bài hát kết thúc tự nhiên
    }
  }

  const nextTrack = playlistTracks[nextIdx];
  if (!nextTrack) return;

  isCrossfading = true;

  const outgoing = currentAudio;
  const incoming = (currentAudio === audioPrimary) ? audioSecondary : audioPrimary;

  const streamUrl = `/api/stream?v=${nextTrack.id}`;
  incoming.src = streamUrl;
  incoming.currentTime = 0;
  incoming.volume = 0;

  const userVol = (parseInt(volumeSlider?.value, 10) || 80) / 100;
  const targetDurationMs = crossfadeDuration * 1000;
  let crossfadeStartTime = null;
  let uiSwitched = false;

  // Tải trước lời bài hát cho bài tiếp theo
  fetchLyricsForTrack(nextTrack);

  const startFade = () => {
    crossfadeStartTime = performance.now();

    function step(now) {
      if (!isCrossfading) return;
      const elapsed = now - crossfadeStartTime;
      const progress = Math.min(1, Math.max(0, elapsed / targetDurationMs));

      // Công thức Equal-Power Crossfade chuẩn phòng thu:
      // Giữ mức năng lượng âm lượng ổn định xuyên suốt quá trình chuyển bài
      const gainOut = Math.cos(progress * 0.5 * Math.PI);
      const gainIn = Math.sin(progress * 0.5 * Math.PI);

      try {
        outgoing.volume = Math.max(0, Math.min(1, userVol * gainOut));
        incoming.volume = Math.max(0, Math.min(1, userVol * gainIn));
      } catch (_) {}

      // Khi đạt 50% tiến trình chuyển bài, chuyển giao diện sang bài mới mượt mà
      if (!uiSwitched && progress >= 0.5) {
        uiSwitched = true;
        currentIndex = nextIdx;
        updateTrackUI(nextTrack);
        setupMediaSession(nextTrack);
        highlightActiveQueueItem(nextTrack.id);
        saveCurrentPlaybackState(true);
      }

      if (progress < 1) {
        crossfadeRaf = requestAnimationFrame(step);
      } else {
        // Hoàn tất Crossfade: Tắt kênh cũ và chuyển kênh mới thành kênh chính
        try {
          outgoing.pause();
          outgoing.currentTime = 0;
          outgoing.removeAttribute('src');
          outgoing.load();
        } catch (_) {}

        incoming.volume = userVol;
        currentAudio = incoming;
        pendingAudio = outgoing;
        html5Audio = currentAudio;
        isCrossfading = false;
        crossfadeRaf = null;

        if (!uiSwitched) {
          currentIndex = nextIdx;
          updateTrackUI(nextTrack);
          setupMediaSession(nextTrack);
          highlightActiveQueueItem(nextTrack.id);
          saveCurrentPlaybackState(true);
        }
      }
    }

    crossfadeRaf = requestAnimationFrame(step);
  };

  incoming.play().then(() => {
    startFade();
  }).catch(err => {
    console.warn('Crossfade incoming play failed:', err);
    isCrossfading = false;
    crossfadeRaf = null;
  });
}

function fadeTransitionTrack(streamUrl, track, userVol) {
  const fadeOutDuration = 200;
  const fadeInDuration = 250;
  const oldAudio = currentAudio;
  const newAudio = (oldAudio === audioPrimary) ? audioSecondary : audioPrimary;

  newAudio.src = streamUrl;
  newAudio.currentTime = 0;
  newAudio.volume = 0;

  const startFadeOut = performance.now();
  const initialVol = oldAudio.volume || userVol;

  function stepFadeOut(now) {
    const elapsed = now - startFadeOut;
    const p = Math.min(1, elapsed / fadeOutDuration);
    oldAudio.volume = Math.max(0, initialVol * (1 - p));

    if (p < 1) {
      requestAnimationFrame(stepFadeOut);
    } else {
      try {
        oldAudio.pause();
        oldAudio.currentTime = 0;
        oldAudio.removeAttribute('src');
        oldAudio.load();
      } catch (_) {}

      currentAudio = newAudio;
      pendingAudio = oldAudio;
      html5Audio = currentAudio;

      newAudio.play().then(() => {
        const startFadeIn = performance.now();
        function stepFadeIn(nowIn) {
          const elapsedIn = nowIn - startFadeIn;
          const pIn = Math.min(1, elapsedIn / fadeInDuration);
          newAudio.volume = Math.min(1, userVol * pIn);
          if (pIn < 1) {
            requestAnimationFrame(stepFadeIn);
          } else {
            newAudio.volume = userVol;
          }
        }
        requestAnimationFrame(stepFadeIn);
      }).catch(err => {
        console.warn('New audio play failed in fadeTransition:', err);
      });
    }
  }

  requestAnimationFrame(stepFadeOut);
}

function playDirectTrack(index, startTime = 0) {
  if (index < 0 || index >= playlistTracks.length) return;
  if (isCrossfading) cancelActiveCrossfade();

  currentIndex = index;
  const track = playlistTracks[index];
  const streamUrl = `/api/stream?v=${track.id}`;
  const userVol = (parseInt(volumeSlider?.value, 10) || 80) / 100;

  // Nếu đang nghe nhạc và chuyển bài thủ công (Next/Prev/Click hàng đợi), chuyển bằng hiệu ứng fade mượt mà
  const shouldSmoothTransition = isPlaying && currentAudio.currentTime > 0.5 && crossfadeDuration > 0 && startTime === 0;

  if (shouldSmoothTransition) {
    fadeTransitionTrack(streamUrl, track, userVol);
  } else {
    if (currentAudio.src !== window.location.origin + streamUrl) {
      currentAudio.src = streamUrl;
    }
    if (startTime > 0) {
      currentAudio.currentTime = startTime;
    }
    currentAudio.volume = userVol;

    // 3s Watchdog: nếu stream server chưa phát trong 3s, tự đổi sang link Piped trực tiếp trên client
    const targetTrackId = track.id;
    const watchdog = setTimeout(async () => {
      if (currentAudio.readyState < 2 && currentAudio.src.includes('/api/stream') && currentIndex === index) {
        console.warn('[WATCHDOG] Luồng phát server chậm (>3s), tự kích hoạt luồng Piped trực tiếp...');
        const directCdnUrl = await getDirectAudioStream(targetTrackId);
        if (directCdnUrl && currentIndex === index) {
          currentAudio.src = directCdnUrl;
          if (startTime > 0) currentAudio.currentTime = startTime;
          currentAudio.volume = userVol;
          currentAudio.play().catch(e => console.warn('Watchdog direct play error:', e));
        }
      }
    }, 3000);

    const onAudioStarted = () => {
      clearTimeout(watchdog);
      currentAudio.removeEventListener('playing', onAudioStarted);
      currentAudio.removeEventListener('timeupdate', onAudioStarted);
    };
    currentAudio.addEventListener('playing', onAudioStarted, { once: true });
    currentAudio.addEventListener('timeupdate', onAudioStarted, { once: true });

    currentAudio.play().catch(async (err) => {
      console.log('Audio stream failed or prevented, checking Piped fallback:', err);
      const directCdnUrl = await getDirectAudioStream(track.id);
      if (directCdnUrl && currentAudio.src !== directCdnUrl) {
        currentAudio.src = directCdnUrl;
        if (startTime > 0) currentAudio.currentTime = startTime;
        currentAudio.volume = userVol;
        currentAudio.play().catch(e => console.warn('Piped direct play:', e));
      }
    });
  }

  updateTrackUI(track);
  setupMediaSession(track);
  highlightActiveQueueItem(track.id);
  saveCurrentPlaybackState(true);
}

// ==========================================
// 3. YouTube IFrame Player Initialization
// ==========================================
function disableYouTubeCaptions() {
  if (!ytPlayer) return;
  try {
    if (typeof ytPlayer.unloadModule === 'function') {
      ytPlayer.unloadModule('captions');
      ytPlayer.unloadModule('cc');
    }
    if (typeof ytPlayer.setOption === 'function') {
      ytPlayer.setOption('captions', 'track', {});
      ytPlayer.setOption('cc', 'track', {});
      ytPlayer.setOption('captions', 'fontSize', 0);
    }
  } catch (e) {}
}

let ytReadyCallbacks = [];

function initYouTubePlayer(callback) {
  if (callback) {
    if (isYtReady && ytPlayer && ytPlayer.loadVideoById) {
      callback();
      return;
    }
    ytReadyCallbacks.push(callback);
  }

  if (ytPlayer || !window.YT || !window.YT.Player) return;

  const playerContainer = document.getElementById('ytPlayer');
  if (!playerContainer) return;

  try {
    const originUrl = window.location.protocol.startsWith('http') ? window.location.origin : undefined;
    ytPlayer = new YT.Player('ytPlayer', {
      height: '100%',
      width: '100%',
      playerVars: {
        autoplay: 1,
        controls: 0, // Xoá sạch toàn bộ UI của YouTube
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        enablejsapi: 1,
        fs: 0,
        disablekb: 1,
        iv_load_policy: 3, // Tắt mọi chú thích / pop-up của YouTube
        cc_load_policy: 0, // Tắt hoàn toàn phụ đề / lời bài hát của YouTube
        cc_lang_pref: 'none',
        ...(originUrl ? { origin: originUrl } : {})
      },
      events: {
        onReady: () => {
          isYtReady = true;
          disableYouTubeCaptions();
          // Đồng bộ âm lượng và bỏ mute ngay khi YouTube Player khởi tạo xong
          const currentVol = parseInt(volumeSlider?.value, 10) || 80;
          try {
            if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
            if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(currentVol);
          } catch (_) {}

          while (ytReadyCallbacks.length > 0) {
            const cb = ytReadyCallbacks.shift();
            try { cb(); } catch (e) { console.error('YT callback err:', e); }
          }
        },
        onStateChange: onYtStateChange,
        onError: (e) => {
          console.warn('YouTube Player error:', e);
          showToast('Video không hỗ trợ nhúng hoặc lỗi phát. Đang quay lại chế độ nghe nhạc...', 'error');
          switchToArtMode();
        }
      }
    });
  } catch (err) {
    console.error('Failed to instantiate YT.Player:', err);
  }
}

window.onYouTubeIframeAPIReady = function() {
  initYouTubePlayer();
};

if (window.YT && window.YT.Player) {
  initYouTubePlayer();
}

let pendingIFrameSeekTime = null;

function onYtStateChange(event) {
  if (playbackEngine !== 'iframe') return;

  const state = event.data;
  if (state === YT.PlayerState.PLAYING) {
    isPlaying = true;
    updatePlayPauseUI(true);
    updateStatus('Đang phát (YouTube Video)', true);
    soundWaves.classList.add('active');
    startIframeProgressTimer();
    startLyricsAnimation();

    // Đồng bộ mức âm lượng và bỏ mute ngay khi bắt đầu phát video
    const currentVol = parseInt(volumeSlider?.value, 10) || 80;
    try {
      if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(currentVol);
    } catch (_) {}

    // Bắt buộc seek tới đúng giây đang nghe nếu YouTube bỏ qua startSeconds
    if (pendingIFrameSeekTime !== null && pendingIFrameSeekTime > 0) {
      const targetTime = pendingIFrameSeekTime;
      pendingIFrameSeekTime = null;
      try {
        ytPlayer.seekTo(targetTime, true);
      } catch (_) {}
    }

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
    updateMediaSessionPosition(true);

    // Loại bỏ hoàn toàn lyrics/subtitles của YouTube iframe
    disableYouTubeCaptions();
    setTimeout(disableYouTubeCaptions, 150);
    setTimeout(disableYouTubeCaptions, 500);

    // Tự động khôi phục danh sách hàng đợi từ YouTube Mix nếu danh sách đang trống
    if (playlistTracks.length === 0 && ytPlayer && typeof ytPlayer.getPlaylist === 'function') {
      try {
        const ids = ytPlayer.getPlaylist();
        if (Array.isArray(ids) && ids.length > 0) {
          playlistTracks = ids.map((id, idx) => ({
            id: id,
            title: `Bài hát #${idx + 1}`,
            artist: 'YouTube Mix',
            duration: 0,
            thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
          }));
          updateQueueCountDisplay(playlistTracks.length);
          renderQueueList();
          const activeIdx = typeof ytPlayer.getPlaylistIndex === 'function' ? ytPlayer.getPlaylistIndex() : 0;
          if (activeIdx >= 0 && ids[activeIdx]) {
            currentIndex = activeIdx;
            highlightActiveQueueItem(ids[activeIdx]);
          }
        }
      } catch (_) {}
    }

    // Tự động cập nhật tiêu đề thật và kênh từ video đang phát
    try {
      const vData = typeof ytPlayer.getVideoData === 'function' ? ytPlayer.getVideoData() : null;
      if (vData && vData.title && playlistTracks.length > 0) {
        const curId = vData.video_id;
        const found = playlistTracks.find(t => t.id === curId);
        if (found && (!found.title || found.title.startsWith('Bài hát #') || found.title === 'Đang phát...')) {
          found.title = vData.title;
          if (vData.author) found.artist = vData.author;
          updateTrackUI(found);
          renderQueueList();
        }
      }
    } catch (_) {}

    if (currentIndex >= 0 && playlistTracks[currentIndex]) {
      updateTrackUI(playlistTracks[currentIndex]);
      highlightActiveQueueItem(playlistTracks[currentIndex].id);
    }
  } else if (state === YT.PlayerState.PAUSED) {
    isPlaying = false;
    updatePlayPauseUI(false);
    updateStatus('Tạm dừng', false);
    soundWaves.classList.remove('active');
    stopIframeProgressTimer();
    stopLyricsAnimation();
    saveCurrentPlaybackState();

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    updateMediaSessionPosition(true);
  } else if (state === YT.PlayerState.ENDED) {
    stopLyricsAnimation();
    if (repeatMode === 'ONE') {
      ytPlayer.seekTo(0, true);
      ytPlayer.playVideo();
    } else {
      playNextTrack();
    }
  }
}

function playIFrameTrack(videoId, startTime = 0) {
  pendingIFrameSeekTime = startTime;
  if (!ytPlayer || !isYtReady || !ytPlayer.loadVideoById) {
    initYouTubePlayer(() => {
      playIFrameTrack(videoId, startTime);
    });
    return;
  }
  try {
    // Luôn đồng bộ âm lượng và bỏ mute cho iframe trước khi play
    const currentVol = parseInt(volumeSlider?.value, 10) || 80;
    try {
      if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(currentVol);
    } catch (_) {}

    const videoData = (typeof ytPlayer.getVideoData === 'function') ? ytPlayer.getVideoData() : null;
    const currentId = videoData ? videoData.video_id : '';
    if (currentId === videoId && typeof ytPlayer.seekTo === 'function') {
      if (startTime > 0) {
        ytPlayer.seekTo(startTime, true);
        pendingIFrameSeekTime = null;
      }
      ytPlayer.playVideo();
    } else {
      ytPlayer.loadVideoById({ videoId, startSeconds: Math.max(0, startTime) });
      // Dự phòng seekTo kép vì một số trình duyệt bỏ qua startSeconds của YouTube
      if (startTime > 0) {
        setTimeout(() => {
          try {
            if (ytPlayer && typeof ytPlayer.seekTo === 'function') {
              ytPlayer.seekTo(startTime, true);
            }
          } catch (_) {}
        }, 120);
      }
    }
    disableYouTubeCaptions();
    setTimeout(disableYouTubeCaptions, 200);
  } catch (err) {
    console.warn('playIFrameTrack err:', err);
  }
  if (currentIndex >= 0 && playlistTracks[currentIndex]) {
    updateTrackUI(playlistTracks[currentIndex]);
    highlightActiveQueueItem(playlistTracks[currentIndex].id);
  }
  saveCurrentPlaybackState(true);
}

function startIframeProgressTimer() {
  stopIframeProgressTimer();
  progressUpdateInterval = setInterval(() => {
    if (playbackEngine !== 'iframe' || isDraggingProgress || !ytPlayer || !ytPlayer.getCurrentTime) return;
    const current = ytPlayer.getCurrentTime() || 0;
    const total = ytPlayer.getDuration() || 0;

    currentTimeEl.textContent = formatTime(current);
    totalDurationEl.textContent = formatTime(total);

    if (total > 0) {
      const pct = Math.min((current / total) * 100, 100);
      progressFill.style.width = `${pct}%`;
      progressThumb.style.left = `${pct}%`;
    }

    syncLyrics(current);
    updateMediaSessionPosition();
    saveCurrentPlaybackState();
  }, 500);
}

function stopIframeProgressTimer() {
  if (progressUpdateInterval) {
    clearInterval(progressUpdateInterval);
    progressUpdateInterval = null;
  }
}

// ==========================================
// 4. Loading Playlist & Videos
// ==========================================
const CURATED_PRESETS = {
  'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj': {
    title: 'Pop & Trending Hits',
    entries: [
      { id: 'kPa7bsKwL-c', title: 'Die With A Smile', artist: 'Lady Gaga, Bruno Mars', duration: 251, thumbnail: 'https://i.ytimg.com/vi/kPa7bsKwL-c/hqdefault.jpg' },
      { id: 'eVli-tstM5E', title: 'Espresso', artist: 'Sabrina Carpenter', duration: 175, thumbnail: 'https://i.ytimg.com/vi/eVli-tstM5E/hqdefault.jpg' },
      { id: 'd5gf9dXbPi0', title: 'BIRDS OF A FEATHER', artist: 'Billie Eilish', duration: 193, thumbnail: 'https://i.ytimg.com/vi/d5gf9dXbPi0/hqdefault.jpg' },
      { id: '-uTX1n_s6g8', title: 'Taste', artist: 'Sabrina Carpenter', duration: 157, thumbnail: 'https://i.ytimg.com/vi/-uTX1n_s6g8/hqdefault.jpg' },
      { id: '1RKqOmSkGgM', title: 'Good Luck, Babe!', artist: 'Chappell Roan', duration: 218, thumbnail: 'https://i.ytimg.com/vi/1RKqOmSkGgM/hqdefault.jpg' },
      { id: 'xXv4Fv6k54E', title: 'I Had Some Help', artist: 'Post Malone ft. Morgan Wallen', duration: 178, thumbnail: 'https://i.ytimg.com/vi/xXv4Fv6k54E/hqdefault.jpg' },
      { id: 'Oa_RSwwpPaA', title: 'Beautiful Things', artist: 'Benson Boone', duration: 180, thumbnail: 'https://i.ytimg.com/vi/Oa_RSwwpPaA/hqdefault.jpg' },
      { id: 'q3zKK4vZyEg', title: 'Fortnight', artist: 'Taylor Swift ft. Post Malone', duration: 228, thumbnail: 'https://i.ytimg.com/vi/q3zKK4vZyEg/hqdefault.jpg' },
      { id: 'aezstCBHopQ', title: 'Too Sweet', artist: 'Hozier', duration: 251, thumbnail: 'https://i.ytimg.com/vi/aezstCBHopQ/hqdefault.jpg' },
      { id: 'GZ3zL7kT6_c', title: 'Lose Control', artist: 'Teddy Swims', duration: 210, thumbnail: 'https://i.ytimg.com/vi/GZ3zL7kT6_c/hqdefault.jpg' }
    ]
  },
  'PLOzDu-MXXL3gX4VZsOqL_sHlK1uM7yPjM': {
    title: 'Lofi Chill Coffee',
    entries: [
      { id: 'jfKfPfyJRdk', title: 'lofi hip hop radio - beats to relax/study to', artist: 'Lofi Girl', duration: 0, thumbnail: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg' },
      { id: '5qap5aO4i9A', title: 'Lofi Hip Hop Chill Beats', artist: 'ChilledCow', duration: 180, thumbnail: 'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg' },
      { id: 'v7BOy7q5x9g', title: 'Coffee Shop Acoustic Chill', artist: 'Lofi Records', duration: 160, thumbnail: 'https://i.ytimg.com/vi/v7BOy7q5x9g/hqdefault.jpg' },
      { id: '9bZkp7q19f0', title: 'Late Night Rain Lofi Study', artist: 'Chillhop Music', duration: 155, thumbnail: 'https://i.ytimg.com/vi/9bZkp7q19f0/hqdefault.jpg' },
      { id: 'oWfZi_6j7h4', title: 'Aesthetic Sunset Melody', artist: 'Lofi Lounge', duration: 145, thumbnail: 'https://i.ytimg.com/vi/oWfZi_6j7h4/hqdefault.jpg' }
    ]
  },
  'PL15B1E77BB5708555': {
    title: 'Acoustic Guitar Hits',
    entries: [
      { id: '09839DpTctU', title: 'Hotel California (Acoustic Live)', artist: 'Eagles', duration: 432, thumbnail: 'https://i.ytimg.com/vi/09839DpTctU/hqdefault.jpg' },
      { id: 'JxPj3GAYYZ0', title: 'Tears In Heaven (Acoustic Live)', artist: 'Eric Clapton', duration: 276, thumbnail: 'https://i.ytimg.com/vi/JxPj3GAYYZ0/hqdefault.jpg' },
      { id: 'tH2w6Oxx0kQ', title: 'Dust in the Wind', artist: 'Kansas', duration: 206, thumbnail: 'https://i.ytimg.com/vi/tH2w6Oxx0kQ/hqdefault.jpg' },
      { id: 'UrIiLvgEE4U', title: 'More Than Words', artist: 'Extreme', duration: 247, thumbnail: 'https://i.ytimg.com/vi/UrIiLvgEE4U/hqdefault.jpg' },
      { id: '6hzrDeceEKc', title: 'Wonderwall (Acoustic Version)', artist: 'Oasis', duration: 258, thumbnail: 'https://i.ytimg.com/vi/6hzrDeceEKc/hqdefault.jpg' },
      { id: 'RBumgq5yVrA', title: 'Let Her Go', artist: 'Passenger', duration: 254, thumbnail: 'https://i.ytimg.com/vi/RBumgq5yVrA/hqdefault.jpg' },
      { id: '2Vv-BfVoq4g', title: 'Perfect', artist: 'Ed Sheeran', duration: 263, thumbnail: 'https://i.ytimg.com/vi/2Vv-BfVoq4g/hqdefault.jpg' }
    ]
  }
};

async function fetchOEmbedTrackInfo(videoId) {
  // 1. YouTube Official oEmbed (CORS enabled)
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.title) {
        return { title: data.title, artist: data.author_name || 'YouTube' };
      }
    }
  } catch (_) {}

  // 2. Server Proxy oEmbed
  try {
    const res = await fetch(`/api/oembed?v=${videoId}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.title) {
        return { title: data.title, artist: data.artist || 'YouTube' };
      }
    }
  } catch (_) {}

  // 3. noembed fallback
  try {
    const res = await fetch(`https://noembed.com/embed?url=https://www.youtube.com/watch?v=${videoId}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.title) {
        return { title: data.title, artist: data.author_name || 'YouTube' };
      }
    }
  } catch (_) {}

  return null;
}

async function resolveQueueTrackNames(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) return;
  for (let i = 0; i < tracks.length; i += 4) {
    const batch = tracks.slice(i, i + 4);
    await Promise.all(batch.map(async (t) => {
      if (!t.title || t.title.startsWith('Bài hát #') || t.title === 'Đang phát...' || t.title === 'Track') {
        const info = await fetchOEmbedTrackInfo(t.id);
        if (info && info.title) {
          t.title = info.title;
          t.artist = info.artist;
        }
      }
    }));
    renderQueueList();
    if (currentIndex >= 0 && tracks[currentIndex]) {
      updateTrackUI(tracks[currentIndex]);
    }
  }
}

function parseYouTubeInput(input) {
  if (!input) return null;
  input = input.trim();

  try {
    const urlObj = new URL(input);
    const listId = urlObj.searchParams.get('list');
    let vid = urlObj.searchParams.get('v');
    if (!vid && urlObj.hostname.includes('youtu.be')) {
      vid = urlObj.pathname.slice(1);
    }
    if (listId) {
      const seed = vid || (listId.startsWith('RD') && listId.length >= 13 ? listId.slice(2) : null);
      return { type: 'playlist', id: listId, videoId: seed };
    }
    if (vid) {
      return { type: 'video', id: vid };
    }
  } catch (e) {}

  if (input.startsWith('PL') || input.startsWith('RD') || input.startsWith('UU') || input.startsWith('OLAK5uy_')) {
    const seed = input.startsWith('RD') && input.length >= 13 ? input.slice(2) : null;
    return { type: 'playlist', id: input, videoId: seed };
  }
  if (input.length === 11) {
    return { type: 'video', id: input };
  }
  return null;
}

async function loadPlaylist(listId, videoId = null) {
  if (CURATED_PRESETS[listId]) {
    const preset = CURATED_PRESETS[listId];
    currentPlaylistId = listId;
    playlistTracks = JSON.parse(JSON.stringify(preset.entries));
    updateQueueCountDisplay(playlistTracks.length);
    renderQueueList();
    setInputCardCollapsed(true);
    showToast(`Đã tải danh sách: ${preset.title}!`, 'success');
    if (playbackEngine === 'direct') {
      playDirectTrack(0);
    } else {
      currentIndex = 0;
      playIFrameTrack(playlistTracks[0].id);
    }
    return;
  }

  if (!videoId && listId.startsWith('RD') && listId.length >= 13) {
    videoId = listId.slice(2);
  }

  // INSTANT SEED: Khởi tạo và phát ngay bài seed trong 0ms để người dùng nghe nhạc lập tức!
  if (videoId && (playlistTracks.length === 0 || currentPlaylistId !== listId)) {
    const seedTrack = {
      id: videoId,
      title: 'Đang tải bài hát...',
      artist: 'YouTube Mix',
      duration: 0,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    };
    currentPlaylistId = listId;
    playlistTracks = [seedTrack];
    updateQueueCountDisplay(1);
    renderQueueList();
    setInputCardCollapsed(true);
    playDirectTrack(0);

    fetchOEmbedTrackInfo(videoId).then(info => {
      if (info && info.title) {
        seedTrack.title = info.title;
        seedTrack.artist = info.artist;
        updateTrackUI(seedTrack);
        renderQueueList();
      }
    });
  }

  showToast('Đang quét danh sách bài hát từ YouTube...', 'info');
  updateStatus('Đang tải playlist...', true);

  const queryUrl = videoId 
    ? `/api/playlist?list=${encodeURIComponent(listId)}&v=${encodeURIComponent(videoId)}`
    : `/api/playlist?list=${encodeURIComponent(listId)}`;

  try {
    const res = await fetch(queryUrl);
    if (!res.ok) throw new Error('Không thể tải playlist');
    const data = await res.json();

    if (!data.entries || data.entries.length === 0) {
      if (!videoId) showToast('Playlist trống hoặc không công khai', 'error');
      return;
    }

    // Nếu chỉ có 1 bài hát, tự động bổ sung danh sách gợi ý liên quan từ Invidious
    if (data.entries.length === 1 && videoId) {
      try {
        const invRes = await fetch(`https://yt.chocolatemoo53.com/api/v1/videos/${videoId}`, { signal: AbortSignal.timeout(3000) });
        if (invRes.ok) {
          const invData = await invRes.json();
          if (Array.isArray(invData.recommendedVideos) && invData.recommendedVideos.length > 0) {
            const moreTracks = invData.recommendedVideos.map(r => ({
              id: r.videoId,
              title: r.title,
              artist: r.author || 'YouTube',
              duration: r.lengthSeconds || 0,
              thumbnail: `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`
            }));
            data.entries.push(...moreTracks);
          }
        }
      } catch (_) {}
    }

    currentPlaylistId = listId;
    const currentTrackId = playlistTracks[currentIndex]?.id;
    playlistTracks = data.entries;
    const matchIdx = playlistTracks.findIndex(t => t.id === currentTrackId);
    if (matchIdx >= 0) {
      currentIndex = matchIdx;
    }
    updateQueueCountDisplay(playlistTracks.length);
    renderQueueList();
    setInputCardCollapsed(true);

    // Save complete tracks to history & cache
    savePlaylistToHistory(listId, data.title || 'Playlist YouTube', videoId, playlistTracks, playlistUrlInput.value);

    showToast(`Đã tải thành công ${playlistTracks.length} bài hát!`, 'success');

    // Start playing first track if not already playing
    if (!isPlaying) {
      playDirectTrack(currentIndex >= 0 ? currentIndex : 0);
    }
  } catch (err) {
    console.error('Fetch playlist error:', err);
    showToast('Đang quét danh sách bài hát...', 'info');
    if (ytPlayer && ytPlayer.loadPlaylist) {
      ytPlayer.loadPlaylist({ list: listId, listType: 'playlist', index: 0, startSeconds: 0 });

      // Tự động khôi phục danh sách bài hát trực tiếp từ YouTube Iframe API
      let checkAttempts = 0;
      const pollPlaylist = setInterval(() => {
        checkAttempts++;
        if (checkAttempts > 20) {
          clearInterval(pollPlaylist);
          return;
        }
        try {
          const ids = ytPlayer.getPlaylist();
          if (Array.isArray(ids) && ids.length > 0) {
            clearInterval(pollPlaylist);
            // Dừng ngay video player để phát bằng Audio gốc tắt màn hình
            try { ytPlayer.pauseVideo(); } catch (_) {}
            currentPlaylistId = listId;
            playlistTracks = ids.map((id, idx) => ({
              id: id,
              title: idx === 0 && videoId ? 'Đang phát...' : `Bài hát #${idx + 1}`,
              artist: 'YouTube Mix',
              duration: 0,
              thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
            }));
            updateQueueCountDisplay(playlistTracks.length);
            renderQueueList();
            setInputCardCollapsed(true);
            highlightActiveQueueItem(ids[0]);
            resolveQueueTrackNames(playlistTracks);
            // Luôn luôn phát bằng Audio để nghe khi tắt màn hình
            playDirectTrack(0);
          }
        } catch (_) {}
      }, 600);
    }
  }
}

async function loadSingleVideo(videoId) {
  showToast('Đang lấy thông tin bài hát...', 'info');
  const track = {
    id: videoId,
    title: 'Đang tải bài hát...',
    artist: 'YouTube',
    duration: 0,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  };

  currentPlaylistId = null;
  playlistTracks = [track];
  currentIndex = 0;
  updateQueueCountDisplay(1);
  renderQueueList();
  setInputCardCollapsed(true);

  fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
    .then(r => r.json())
    .then(data => {
      track.title = data.title;
      track.artist = data.author_name;
      updateTrackUI(track);
      renderQueueList();
    }).catch(() => {});

  if (playbackEngine === 'direct') {
    playDirectTrack(0);
  } else {
    playIFrameTrack(videoId);
  }
}

// ==========================================
// Dynamic Ambient Art Glow (Extract Colors from Thumbnail)
// ==========================================
const colorCache = new Map();

function extractPaletteFromImage(thumbUrl, callback) {
  if (colorCache.has(thumbUrl)) {
    callback(colorCache.get(thumbUrl));
    return;
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';

  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      // Downscale to 32x18 for ultra-fast instant sampling (under 1ms)
      canvas.width = 32;
      canvas.height = 18;
      ctx.drawImage(img, 0, 0, 32, 18);
      const data = ctx.getImageData(0, 0, 32, 18).data;

      let bestR = 250, bestG = 35, bestB = 59;
      let secondR = 245, secondG = 158, secondB = 11;
      let maxScore = -1;
      let secondMaxScore = -1;
      let totalR = 0, totalG = 0, totalB = 0, validPixels = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        if (a < 128) continue;

        totalR += r;
        totalG += g;
        totalB += b;
        validPixels++;

        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        const brightness = (r + g + b) / 3;

        // Bỏ qua điểm ảnh quá tối hoặc quá cháy sáng
        if (brightness < 35 || brightness > 235) continue;

        // Điểm bão hoà màu (độ tươi và rực rỡ)
        const score = delta * (1 - Math.abs(brightness - 128) / 140);
        if (score > maxScore) {
          secondMaxScore = maxScore;
          secondR = bestR;
          secondG = bestG;
          secondB = bestB;

          maxScore = score;
          bestR = r;
          bestG = g;
          bestB = b;
        } else if (score > secondMaxScore && (Math.abs(r - bestR) + Math.abs(g - bestG) + Math.abs(b - bestB)) > 60) {
          secondMaxScore = score;
          secondR = r;
          secondG = g;
          secondB = b;
        }
      }

      let primary, secondary;
      if (maxScore > 18) {
        primary = `${bestR}, ${bestG}, ${bestB}`;
        secondary = `${secondR}, ${secondG}, ${secondB}`;
      } else if (validPixels > 0) {
        const avgR = Math.round(totalR / validPixels);
        const avgG = Math.round(totalG / validPixels);
        const avgB = Math.round(totalB / validPixels);
        primary = `${avgR}, ${avgG}, ${avgB}`;
        secondary = `${Math.min(255, avgR + 30)}, ${Math.min(255, avgG + 20)}, ${Math.max(0, avgB - 20)}`;
      } else {
        primary = '250, 35, 59';
        secondary = '245, 158, 11';
      }

      const res = { primary, secondary };
      colorCache.set(thumbUrl, res);
      callback(res);
    } catch (e) {
      console.warn('Canvas extract error, using fallback color:', e);
      callback({ primary: '250, 35, 59', secondary: '245, 158, 11' });
    }
  };

  img.onerror = () => {
    callback({ primary: '250, 35, 59', secondary: '245, 158, 11' });
  };

  img.src = thumbUrl;
}

function applyArtGlow(videoId, fallbackThumb) {
  // Ưu tiên load qua endpoint proxy /api/thumb?v=... để cùng domain tránh mọi lỗi CORS Canvas
  const proxyThumb = videoId ? `/api/thumb?v=${videoId}` : (fallbackThumb || '');
  if (!proxyThumb) return;

  extractPaletteFromImage(proxyThumb, ({ primary, secondary }) => {
    if (artFrame) {
      artFrame.style.setProperty('--art-glow-rgb', primary);
    }
    if (ambientGlow) {
      ambientGlow.style.background = `radial-gradient(circle at 45% 35%, rgba(${primary}, 0.32) 0%, rgba(${secondary}, 0.22) 45%, transparent 75%)`;
    }
  });
}

// ==========================================
// 5. Track UI & Queue Rendering
// ==========================================
function loadCrispAlbumArt(track) {
  if (!albumArt || !track) return;
  const videoId = track.id;
  // Chuỗi chất lượng giảm dần từ cao nhất đến thấp nhất
  const sources = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    track.thumbnail || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
  ];
  let step = 0;

  function tryNext() {
    step++;
    if (step < sources.length) {
      albumArt.src = sources[step];
    }
  }

  albumArt.onload = function() {
    // YouTube trả về ảnh placeholder giả 120x90 khi không có maxresdefault
    if (this.naturalWidth === 120 && this.naturalHeight === 90 && step < sources.length - 1) {
      tryNext();
    }
  };

  albumArt.onerror = function() {
    tryNext();
  };

  albumArt.src = sources[0];
}

function updateTrackUI(track) {
  if (!track) return;
  trackTitle.textContent = track.title || 'Bài hát đang phát';
  trackArtist.textContent = track.artist || 'Nghệ sĩ';
  document.title = `▶ ${track.title} - LockTune`;

  // Ưu tiên tải ảnh HD sắc nét nhất (maxresdefault 1280x720 -> sddefault 640x480 -> hqdefault 480x360)
  loadCrispAlbumArt(track);

  // Tự động phân tích màu của hình ảnh và áp dụng bóng đổ (box-shadow) màu tương ứng
  const glowThumb = track.thumbnail || `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`;
  applyArtGlow(track.id, glowThumb);

  // Cập nhật metadata MediaSession cho màn hình khóa iPhone & Android
  setupMediaSession(track);

  // Update Mobile MiniPlayer
  const miniArt = document.getElementById('miniArt');
  const miniTitle = document.getElementById('miniTitle');
  const miniArtist = document.getElementById('miniArtist');
  const mobileQueueBadge = document.getElementById('mobileQueueBadge');

  if (miniArt) {
    miniArt.src = `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`;
    miniArt.onerror = () => {
      miniArt.src = track.thumbnail || `https://i.ytimg.com/vi/${track.id}/mqdefault.jpg`;
    };
  }
  if (miniTitle) miniTitle.textContent = track.title || 'Bài hát đang phát';
  if (miniArtist) miniArtist.textContent = track.artist || 'Nghệ sĩ';
  if (mobileQueueBadge) mobileQueueBadge.textContent = playlistTracks.length;

  // Load and synchronize lyrics
  loadLyricsForTrack(track);

  // Lập tức lưu trạng thái bài hát mới đang nghe vào localStorage
  saveCurrentPlaybackState(true);
}

function renderQueueList() {
  if (playlistTracks.length === 0) {
    queueList.innerHTML = `
      <div class="queue-empty">
        <div class="empty-icon">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <line x1="8" y1="6" x2="21" y2="6"></line>
            <line x1="8" y1="12" x2="21" y2="12"></line>
            <line x1="8" y1="18" x2="21" y2="18"></line>
          </svg>
        </div>
        <h4>Chưa có bài hát trong danh sách</h4>
        <p>Dán link YouTube playlist để tải toàn bộ bài hát.</p>
      </div>
    `;
    return;
  }

  queueList.innerHTML = playlistTracks.map((t, idx) => `
    <div class="track-item ${idx === currentIndex ? 'active' : ''}" data-index="${idx}" data-id="${t.id}">
      <div class="track-index-col">
        <span class="index-num" style="${idx === currentIndex ? 'display: none;' : ''}">${idx + 1}</span>
        <div class="mini-equalizer" style="${idx === currentIndex ? 'display: flex;' : 'display: none;'}">
          <span class="eq-bar"></span>
          <span class="eq-bar"></span>
          <span class="eq-bar"></span>
        </div>
      </div>
      <img class="track-thumb" src="${t.thumbnail}" alt="Thumb" loading="lazy" onerror="this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=100&q=80'">
      <div class="track-details">
        <div class="track-item-title">${escapeHtml(t.title)}</div>
        <div class="track-item-artist">${escapeHtml(t.artist)}</div>
      </div>
    </div>
  `).join('');

  queueList.querySelectorAll('.track-item').forEach(item => {
    item.addEventListener('click', () => {
      const idx = parseInt(item.getAttribute('data-index'), 10);
      if (!isNaN(idx)) {
        if (playbackEngine === 'direct') {
          playDirectTrack(idx);
        } else {
          currentIndex = idx;
          playIFrameTrack(playlistTracks[idx].id);
        }
      }
    });
  });

  if (currentIndex >= 0 && playlistTracks[currentIndex]) {
    highlightActiveQueueItem(playlistTracks[currentIndex].id);
  }
}

function scrollActiveTrackIntoView(smooth = true) {
  if (!queueList) return;
  const activeItem = queueList.querySelector('.track-item.active');
  if (activeItem) {
    const listRect = queueList.getBoundingClientRect();
    if (listRect.height === 0) {
      // If queue is currently hidden in DOM, retry after next render
      setTimeout(() => scrollActiveTrackIntoView(smooth), 100);
      return;
    }
    const itemRect = activeItem.getBoundingClientRect();
    const currentScroll = queueList.scrollTop;
    const targetScroll = currentScroll + (itemRect.top - listRect.top) - (queueList.clientHeight / 2) + (activeItem.clientHeight / 2);

    queueList.scrollTo({
      top: Math.max(0, targetScroll),
      behavior: smooth ? 'smooth' : 'auto'
    });
  }
}

function highlightActiveQueueItem(videoId) {
  queueList.querySelectorAll('.track-item').forEach(item => {
    const isThis = item.getAttribute('data-id') === videoId;
    if (isThis) {
      item.classList.add('active');
      const idx = item.querySelector('.index-num');
      const eq = item.querySelector('.mini-equalizer');
      if (idx) idx.style.display = 'none';
      if (eq) eq.style.display = 'flex';
      setTimeout(() => scrollActiveTrackIntoView(true), 50);
    } else {
      item.classList.remove('active');
      const idx = item.querySelector('.index-num');
      const eq = item.querySelector('.mini-equalizer');
      if (idx) idx.style.display = 'block';
      if (eq) eq.style.display = 'none';
    }
  });
}

function playNextTrack() {
  if (playlistTracks.length === 0) return;
  let nextIdx = currentIndex + 1;
  if (isShuffle) {
    nextIdx = Math.floor(Math.random() * playlistTracks.length);
  } else if (nextIdx >= playlistTracks.length) {
    if (repeatMode === 'ALL') {
      nextIdx = 0;
    } else {
      return; // End of playlist
    }
  }

  if (playbackEngine === 'direct') {
    playDirectTrack(nextIdx);
  } else {
    currentIndex = nextIdx;
    playIFrameTrack(playlistTracks[nextIdx].id);
  }
}

function playPrevTrack() {
  if (playlistTracks.length === 0) return;
  let prevIdx = currentIndex - 1;
  if (prevIdx < 0) {
    prevIdx = playlistTracks.length - 1;
  }

  if (playbackEngine === 'direct') {
    playDirectTrack(prevIdx);
  } else {
    currentIndex = prevIdx;
    playIFrameTrack(playlistTracks[prevIdx].id);
  }
}

// ==========================================
// 6. MediaSession API (Lock Screen Controls)
// ==========================================
let lastPositionUpdate = 0;
function updateMediaSessionPosition(force = false) {
  if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) return;
  const now = Date.now();
  if (!force && now - lastPositionUpdate < 800) return;
  lastPositionUpdate = now;

  try {
    let duration = 0;
    let position = 0;
    let playbackRate = 1;

    if (playbackEngine === 'direct') {
      duration = html5Audio.duration || (playlistTracks[currentIndex]?.duration || 0);
      position = html5Audio.currentTime || 0;
      playbackRate = html5Audio.playbackRate || 1;
    } else if (ytPlayer && typeof ytPlayer.getDuration === 'function') {
      duration = ytPlayer.getDuration() || 0;
      position = ytPlayer.getCurrentTime() || 0;
      playbackRate = ytPlayer.getPlaybackRate ? ytPlayer.getPlaybackRate() : 1;
    }

    if (duration > 0 && position <= duration && !isNaN(duration) && !isNaN(position)) {
      navigator.mediaSession.setPositionState({
        duration: Math.max(duration, 1),
        playbackRate: playbackRate || 1,
        position: Math.max(0, Math.min(position, duration))
      });
    }
  } catch (e) {
    // Ignore invalid position updates in non-supporting browsers
  }
}

function setupMediaSession(track) {
  if (!('mediaSession' in navigator) || !track) return;

  const videoId = track.id;
  const crispThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const maxResThumb = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  const sdThumb = `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`;

  try {
    // iOS Safari yêu cầu bắt buộc các kích thước tỷ lệ vuông (512x512, 256x256,...) để hiển thị Avatar trên Màn hình khóa
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Bài hát đang phát',
      artist: track.artist || 'Nghệ sĩ',
      album: 'LockTune Web',
      artwork: [
        { src: crispThumb, sizes: '512x512', type: 'image/jpeg' },
        { src: crispThumb, sizes: '384x384', type: 'image/jpeg' },
        { src: crispThumb, sizes: '256x256', type: 'image/jpeg' },
        { src: crispThumb, sizes: '192x192', type: 'image/jpeg' },
        { src: crispThumb, sizes: '128x128', type: 'image/jpeg' },
        { src: crispThumb, sizes: '96x96', type: 'image/jpeg' },
        { src: maxResThumb, sizes: '1280x720', type: 'image/jpeg' },
        { src: sdThumb, sizes: '640x480', type: 'image/jpeg' },
        { src: crispThumb, sizes: '480x360', type: 'image/jpeg' }
      ]
    });
  } catch (e) {
    console.warn('Error setting MediaMetadata:', e);
  }

  // Luôn đồng bộ playbackState để iOS không tắt widget màn hình khóa
  if ('playbackState' in navigator.mediaSession) {
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }

  const handlers = [
    ['play', () => {
      if (playbackEngine === 'direct') html5Audio.play();
      else if (ytPlayer && ytPlayer.playVideo) ytPlayer.playVideo();
    }],
    ['pause', () => {
      if (playbackEngine === 'direct') html5Audio.pause();
      else if (ytPlayer && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
    }],
    ['previoustrack', () => playPrevTrack()],
    ['nexttrack', () => playNextTrack()],
    ['seekto', (details) => {
      if (details.seekTime !== undefined) {
        if (playbackEngine === 'direct') html5Audio.currentTime = details.seekTime;
        else if (ytPlayer && ytPlayer.seekTo) ytPlayer.seekTo(details.seekTime, true);
        updateMediaSessionPosition(true);
      }
    }],
    ['seekbackward', (details) => {
      const skip = details.seekOffset || 10;
      if (playbackEngine === 'direct') {
        html5Audio.currentTime = Math.max(0, html5Audio.currentTime - skip);
      } else if (ytPlayer && ytPlayer.getCurrentTime) {
        ytPlayer.seekTo(Math.max(0, ytPlayer.getCurrentTime() - skip), true);
      }
      updateMediaSessionPosition(true);
    }],
    ['seekforward', (details) => {
      const skip = details.seekOffset || 10;
      if (playbackEngine === 'direct') {
        const total = html5Audio.duration || 0;
        html5Audio.currentTime = Math.min(total, html5Audio.currentTime + skip);
      } else if (ytPlayer && ytPlayer.getCurrentTime) {
        const total = ytPlayer.getDuration() || 0;
        ytPlayer.seekTo(Math.min(total, ytPlayer.getCurrentTime() + skip), true);
      }
      updateMediaSessionPosition(true);
    }]
  ];

  handlers.forEach(([action, handler]) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch (_) {}
  });

  updateMediaSessionPosition(true);
}

// ==========================================
// 7. Scrubber Progress Dragging & Clicking
// ==========================================
function handleScrub(e) {
  if (isCrossfading) cancelActiveCrossfade();
  const rect = progressBarContainer.getBoundingClientRect();
  const clickX = (e.clientX || (e.touches && e.touches[0].clientX)) - rect.left;
  const pct = Math.max(0, Math.min(clickX / rect.width, 1));

  if (playbackEngine === 'direct') {
    const total = html5Audio.duration || (playlistTracks[currentIndex]?.duration || 0);
    html5Audio.currentTime = pct * total;
    progressFill.style.width = `${pct * 100}%`;
    progressThumb.style.left = `${pct * 100}%`;
    currentTimeEl.textContent = formatTime(pct * total);
  } else if (ytPlayer && ytPlayer.getDuration) {
    const total = ytPlayer.getDuration() || 0;
    ytPlayer.seekTo(pct * total, true);
    progressFill.style.width = `${pct * 100}%`;
    progressThumb.style.left = `${pct * 100}%`;
    currentTimeEl.textContent = formatTime(pct * total);
  }
  saveCurrentPlaybackState();
}

progressBarContainer.addEventListener('mousedown', (e) => {
  isDraggingProgress = true;
  handleScrub(e);
});

window.addEventListener('mousemove', (e) => {
  if (isDraggingProgress) handleScrub(e);
});

window.addEventListener('mouseup', () => {
  isDraggingProgress = false;
});

progressBarContainer.addEventListener('touchstart', (e) => {
  isDraggingProgress = true;
  handleScrub(e);
}, { passive: true });

window.addEventListener('touchmove', (e) => {
  if (isDraggingProgress) handleScrub(e);
}, { passive: true });

window.addEventListener('touchend', () => {
  isDraggingProgress = false;
});

// ==========================================
// 8. Player Controls
// ==========================================
playBtn.addEventListener('click', () => {
  if (playbackEngine === 'direct') {
    if (isPlaying) {
      html5Audio.pause();
    } else {
      if (!html5Audio.src && currentIndex >= 0 && playlistTracks[currentIndex]) {
        playDirectTrack(currentIndex);
      } else {
        html5Audio.play();
      }
    }
  } else {
    if (!ytPlayer) return;
    if (isPlaying) ytPlayer.pauseVideo();
    else ytPlayer.playVideo();
  }
});

function updatePlayPauseUI(playing) {
  const miniPlayIcon = document.getElementById('miniPlayIcon');
  const miniPauseIcon = document.getElementById('miniPauseIcon');
  const quickPlayIcon = document.querySelector('.quick-play-icon');
  const quickPauseIcon = document.querySelector('.quick-pause-icon');

  if (playing) {
    playIcon.style.display = 'none';
    pauseIcon.style.display = 'block';
    if (miniPlayIcon) miniPlayIcon.style.display = 'none';
    if (miniPauseIcon) miniPauseIcon.style.display = 'block';
    if (quickPlayIcon) quickPlayIcon.style.display = 'none';
    if (quickPauseIcon) quickPauseIcon.style.display = 'block';
    document.body.classList.add('is-playing');
    document.body.classList.remove('is-paused');
  } else {
    playIcon.style.display = 'block';
    pauseIcon.style.display = 'none';
    if (miniPlayIcon) miniPlayIcon.style.display = 'block';
    if (miniPauseIcon) miniPauseIcon.style.display = 'none';
    if (quickPlayIcon) quickPlayIcon.style.display = 'block';
    if (quickPauseIcon) quickPauseIcon.style.display = 'none';
    document.body.classList.remove('is-playing');
    document.body.classList.add('is-paused');
  }
}

prevBtn.addEventListener('click', () => playPrevTrack());
nextBtn.addEventListener('click', () => playNextTrack());

shuffleBtn.addEventListener('click', () => {
  isShuffle = !isShuffle;
  shuffleBtn.classList.toggle('active', isShuffle);
  showToast(isShuffle ? 'Đã bật trộn bài (Shuffle)' : 'Đã tắt trộn bài', 'info');
});

repeatBtn.addEventListener('click', () => {
  if (repeatMode === 'OFF') {
    repeatMode = 'ALL';
    repeatBtn.classList.add('active');
    repeatBtn.title = 'Lặp lại toàn bộ playlist';
    showToast('Lặp lại danh sách (Loop All)', 'info');
  } else if (repeatMode === 'ALL') {
    repeatMode = 'ONE';
    repeatBtn.classList.add('active');
    repeatBtn.title = 'Lặp lại 1 bài hát';
    showToast('Lặp lại 1 bài hát (Loop One)', 'info');
  } else {
    repeatMode = 'OFF';
    repeatBtn.classList.remove('active');
    repeatBtn.title = 'Tắt lặp lại';
    showToast('Đã tắt lặp lại', 'info');
  }
});

// Crossfade Toggle Listener & UI State
function updateCrossfadeUI() {
  if (!crossfadeBtn || !crossfadeBadge) return;
  if (crossfadeDuration > 0) {
    crossfadeBtn.classList.add('active');
    crossfadeBadge.textContent = `${crossfadeDuration}s`;
    crossfadeBtn.title = `Chuyển bài mượt mà (Crossfade: ${crossfadeDuration}s)`;
  } else {
    crossfadeBtn.classList.remove('active');
    crossfadeBadge.textContent = 'Tắt';
    crossfadeBtn.title = 'Chuyển bài mượt mà (Đang tắt)';
  }
}

if (crossfadeBtn) {
  crossfadeBtn.addEventListener('click', () => {
    const curIdx = CROSSFADE_OPTIONS.indexOf(crossfadeDuration);
    const nextIdx = (curIdx + 1) % CROSSFADE_OPTIONS.length;
    crossfadeDuration = CROSSFADE_OPTIONS[nextIdx];
    localStorage.setItem('locktune_crossfade_sec', crossfadeDuration.toString());
    updateCrossfadeUI();
    if (crossfadeDuration > 0) {
      showToast(`Chuyển bài mượt mà: ${crossfadeDuration} giây (Crossfade)`, 'info');
    } else {
      showToast('Đã tắt hiệu ứng chuyển bài (Crossfade)', 'info');
    }
  });
}
updateCrossfadeUI();

// Volume (with persistence)
const savedAppVolume = parseInt(localStorage.getItem('locktune_volume') ?? '80', 10);

function setAppVolume(vol, persist = true) {
  vol = Math.max(0, Math.min(100, Math.round(vol)));
  if (volumeSlider) volumeSlider.value = vol;
  if (audioPrimary) audioPrimary.volume = vol / 100;
  if (audioSecondary) audioSecondary.volume = vol / 100;
  if (ytPlayer && ytPlayer.setVolume) ytPlayer.setVolume(vol);

  if (persist) {
    localStorage.setItem('locktune_volume', vol.toString());
  }

  if (vol === 0) {
    if (volHighIcon) volHighIcon.style.display = 'none';
    if (volMuteIcon) volMuteIcon.style.display = 'block';
  } else {
    if (volHighIcon) volHighIcon.style.display = 'block';
    if (volMuteIcon) volMuteIcon.style.display = 'none';
  }
}

// Khôi phục mức âm lượng người dùng đã lưu
setAppVolume(isNaN(savedAppVolume) ? 80 : savedAppVolume, false);

if (volumeSlider) {
  volumeSlider.addEventListener('input', (e) => {
    const vol = parseInt(e.target.value, 10);
    setAppVolume(vol);
  });
}

if (muteBtn) {
  muteBtn.addEventListener('click', () => {
    const isMuted = html5Audio.muted;
    html5Audio.muted = !isMuted;
    if (ytPlayer) {
      if (isMuted) ytPlayer.unMute();
      else ytPlayer.mute();
    }

    if (!isMuted) {
      if (volHighIcon) volHighIcon.style.display = 'none';
      if (volMuteIcon) volMuteIcon.style.display = 'block';
      if (volumeSlider) volumeSlider.value = 0;
    } else {
      if (volHighIcon) volHighIcon.style.display = 'block';
      if (volMuteIcon) volMuteIcon.style.display = 'none';
      const lastVol = parseInt(localStorage.getItem('locktune_volume') || '80', 10);
      setAppVolume(lastVol > 0 ? lastVol : 80);
    }
  });
}

// Seek relative (+- seconds)
function seekRelative(offsetSeconds) {
  if (playbackEngine === 'direct') {
    const total = html5Audio.duration || (playlistTracks[currentIndex]?.duration || 0);
    if (!total || isNaN(total)) return;
    const current = html5Audio.currentTime || 0;
    const target = Math.max(0, Math.min(total - 0.5, current + offsetSeconds));
    html5Audio.currentTime = target;
    currentTimeEl.textContent = formatTime(target);
    const pct = Math.min((target / total) * 100, 100);
    progressFill.style.width = `${pct}%`;
    progressThumb.style.left = `${pct}%`;
    saveCurrentPlaybackState();
  } else if (ytPlayer && ytPlayer.getCurrentTime && ytPlayer.seekTo) {
    const total = ytPlayer.getDuration() || (playlistTracks[currentIndex]?.duration || 0);
    const current = ytPlayer.getCurrentTime() || 0;
    const target = Math.max(0, Math.min(total - 0.5, current + offsetSeconds));
    ytPlayer.seekTo(target, true);
    currentTimeEl.textContent = formatTime(target);
    const pct = total > 0 ? Math.min((target / total) * 100, 100) : 0;
    progressFill.style.width = `${pct}%`;
    progressThumb.style.left = `${pct}%`;
    saveCurrentPlaybackState();
  }
}

if (seekBackBtn) {
  seekBackBtn.addEventListener('click', () => seekRelative(-5));
}

if (seekForwardBtn) {
  seekForwardBtn.addEventListener('click', () => seekRelative(5));
}

// ==========================================
// Keyboard Shortcuts: Space (Play/Pause), Up/Down (Volume +-5%), Left/Right (Seek +-5s)
// ==========================================
window.addEventListener('keydown', (e) => {
  // Ignore shortcuts when user is typing in input fields
  const activeTag = document.activeElement ? document.activeElement.tagName : '';
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable)) {
    return;
  }

  // Space -> Play / Pause
  if (e.code === 'Space' || e.key === ' ') {
    e.preventDefault();
    playBtn.click();
    return;
  }

  // ArrowLeft / KeyJ -> Seek backward 5s
  if (e.code === 'ArrowLeft' || e.key === 'ArrowLeft' || e.code === 'KeyJ' || e.key === 'j' || e.key === 'J') {
    e.preventDefault();
    seekRelative(-5);
    return;
  }

  // ArrowRight / KeyL -> Seek forward 5s
  if (e.code === 'ArrowRight' || e.key === 'ArrowRight' || e.code === 'KeyL' || e.key === 'l' || e.key === 'L') {
    e.preventDefault();
    seekRelative(5);
    return;
  }

  // ArrowUp -> Volume +5%
  if (e.code === 'ArrowUp' || e.key === 'ArrowUp') {
    e.preventDefault();
    const currentVol = parseInt(volumeSlider.value, 10) || 0;
    const nextVol = Math.min(100, currentVol + 5);
    setAppVolume(nextVol);
    return;
  }

  // ArrowDown -> Volume -5%
  if (e.code === 'ArrowDown' || e.key === 'ArrowDown') {
    e.preventDefault();
    const currentVol = parseInt(volumeSlider.value, 10) || 0;
    const nextVol = Math.max(0, currentVol - 5);
    setAppVolume(nextVol);
    return;
  }
});

// ==========================================
// Artwork Aspect Ratio Toggle (16:9 / 1:1)
// ==========================================
const artRatioBtn = document.getElementById('artRatioBtn');
const ratioLabel = document.getElementById('ratioLabel');

function setArtworkRatio(ratio) {
  if (!artFrame) return;
  if (ratio === '1:1') {
    artFrame.classList.add('ratio-square');
    if (ratioLabel) ratioLabel.textContent = '1:1';
  } else {
    artFrame.classList.remove('ratio-square');
    if (ratioLabel) ratioLabel.textContent = '16:9';
  }
  localStorage.setItem('locktune_art_ratio', ratio);
}

// Khôi phục tỉ lệ ban đầu (Mặc định 16:9 chuẩn Thumbnail YouTube)
const savedRatio = localStorage.getItem('locktune_art_ratio') || '16:9';
setArtworkRatio(savedRatio);

if (artRatioBtn) {
  artRatioBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isSquare = artFrame && artFrame.classList.contains('ratio-square');
    setArtworkRatio(isSquare ? '16:9' : '1:1');
  });
}

// Chế độ Nghe Nhạc Thuần Túy 100% (Loại bỏ hoàn toàn Video để hỗ trợ Tắt Màn Hình trên iPhone & Android)
function switchToVideoMode() {
  // Đã gỡ bỏ tính năng phát video theo yêu cầu để đảm bảo tắt màn hình nhạc không bao giờ bị dừng
}

function switchToArtMode() {
  playbackEngine = 'direct';
}

if (typeof modeArtBtn !== 'undefined' && modeArtBtn) modeArtBtn.addEventListener('click', switchToArtMode);
if (typeof modeVideoBtn !== 'undefined' && modeVideoBtn) modeVideoBtn.addEventListener('click', switchToVideoMode);

// Form Submit
playlistForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = playlistUrlInput.value.trim();
  if (!val) {
    showToast('Vui lòng dán link YouTube playlist hoặc video', 'error');
    return;
  }

  const parsed = parseYouTubeInput(val);
  if (!parsed) {
    showToast('Link YouTube không hợp lệ!', 'error');
    return;
  }

  if (parsed.type === 'playlist') {
    loadPlaylist(parsed.id, parsed.videoId);
  } else {
    loadSingleVideo(parsed.id);
  }
});

// Presets
document.querySelectorAll('.preset-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    const listId = btn.getAttribute('data-id');
    playlistUrlInput.value = `https://www.youtube.com/playlist?list=${listId}`;
    loadPlaylist(listId);
  });
});

// Paste Button
pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      playlistUrlInput.value = text.trim();
      showToast('Đã dán link từ clipboard!', 'info');
      playlistForm.dispatchEvent(new Event('submit'));
    }
  } catch (err) {
    showToast('Vui lòng dán trực tiếp bằng phím tắt Ctrl+V', 'info');
  }
});

// Share Button
shareBtn.addEventListener('click', () => {
  const currentTrack = playlistTracks[currentIndex];
  const shareUrl = currentTrack ? `https://www.youtube.com/watch?v=${currentTrack.id}` : window.location.href;
  navigator.clipboard.writeText(shareUrl).then(() => {
    showToast('Đã sao chép link vào clipboard!', 'success');
  }).catch(() => {});
});

// Save Playlist Button
saveCurrentPlaylistBtn.addEventListener('click', () => {
  if (!currentPlaylistId) {
    showToast('Chưa có playlist nào đang mở để lưu', 'error');
    return;
  }
  const currentTitle = trackTitle.textContent || 'My Playlist';
  savePlaylistToHistory(currentPlaylistId, currentTitle, null, playlistTracks, playlistUrlInput.value);
  showToast('Đã lưu toàn bộ danh sách bài hát vào ưa thích!', 'success');
});

if (clearQueueBtn) {
  clearQueueBtn.addEventListener('click', () => {
    if (currentPlaylistId) {
      loadPlaylist(currentPlaylistId);
      showToast('Đang làm mới danh sách bài hát...', 'info');
    }
  });
}

// ==========================================
// 9. LocalStorage Playlist Caching & History
// ==========================================
function getSavedPlaylists() {
  try {
    return JSON.parse(localStorage.getItem('locktune_saved_playlists') || '[]');
  } catch (e) {
    return [];
  }
}

function savePlaylistToHistory(id, name, videoId = null, tracks = null, originalUrl = null) {
  let list = getSavedPlaylists();
  list = list.filter(item => item.id !== id);
  const entry = {
    id,
    name: name.slice(0, 35),
    videoId: videoId,
    originalUrl: originalUrl || playlistUrlInput.value,
    count: tracks ? tracks.length : 0,
    date: Date.now()
  };
  list.unshift(entry);
  if (list.length > 8) list = list.slice(0, 8);
  localStorage.setItem('locktune_saved_playlists', JSON.stringify(list));

  // Cache full tracks array
  if (tracks && tracks.length > 0) {
    try {
      localStorage.setItem('locktune_tracks_' + id, JSON.stringify(tracks));
    } catch (e) {
      console.warn('LocalStorage quota limit reached for tracks cache');
    }
  }

  renderSavedPlaylists();
}

function renderSavedPlaylists() {
  const list = getSavedPlaylists();
  if (list.length === 0) {
    savedRow.style.display = 'none';
    return;
  }
  savedRow.style.display = 'flex';
  savedChips.innerHTML = list.map(item => `
    <button class="saved-chip" data-id="${item.id}" title="${escapeHtml(item.name)} (${item.count || 0} bài)">
      🎵 ${escapeHtml(item.name || 'Playlist')} ${item.count ? `(${item.count})` : ''}
    </button>
  `).join('');

  savedChips.querySelectorAll('.saved-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const id = chip.getAttribute('data-id');
      const item = getSavedPlaylists().find(x => x.id === id);
      if (!item) return;

      if (item.originalUrl) {
        playlistUrlInput.value = item.originalUrl;
      } else {
        playlistUrlInput.value = item.videoId 
          ? `https://www.youtube.com/watch?v=${item.videoId}&list=${id}`
          : `https://www.youtube.com/playlist?list=${id}`;
      }

      // Check if we have cached tracks stored!
      try {
        const cachedTracks = JSON.parse(localStorage.getItem('locktune_tracks_' + id) || 'null');
        if (cachedTracks && cachedTracks.length > 0) {
          currentPlaylistId = id;
          playlistTracks = cachedTracks;
          updateQueueCountDisplay(playlistTracks.length);
          renderQueueList();
          setInputCardCollapsed(true);
          showToast(`Đã khôi phục toàn bộ ${playlistTracks.length} bài hát từ bộ nhớ!`, 'success');

          if (playbackEngine === 'direct') {
            playDirectTrack(0);
          } else {
            currentIndex = 0;
            playIFrameTrack(playlistTracks[0].id);
          }
          return;
        }
      } catch (e) {}

      // Fallback: fetch from server
      loadPlaylist(id, item.videoId);
    });
  });
}

// ==========================================
// 10. Playback State Persistence & Resume
// ==========================================
function saveCurrentPlaybackState(force = false) {
  if (currentIndex < 0 || !playlistTracks[currentIndex]) return;
  const now = Date.now();
  // Nếu là timer lưu định kỳ thì áp dụng throttle 2.5s, nhưng nếu là chuyển bài (force = true) thì LẬP TỨC LƯU NGAY
  if (!force && now - lastStateSaveTime < 2500) return;
  lastStateSaveTime = now;

  const current = playbackEngine === 'direct' 
    ? (html5Audio.currentTime || 0)
    : (ytPlayer?.getCurrentTime?.() || 0);

  const total = playbackEngine === 'direct'
    ? (html5Audio.duration || playlistTracks[currentIndex]?.duration || 0)
    : (ytPlayer?.getDuration?.() || 0);

  // Khi lưu định kỳ, không spam lưu lúc bài hát chưa phát
  if (!force && current <= 0.5) return;

  const state = {
    playlistId: currentPlaylistId,
    playlistUrl: playlistUrlInput ? playlistUrlInput.value : '',
    currentIndex: currentIndex,
    track: playlistTracks[currentIndex],
    currentTime: current || 0,
    totalDuration: total || 0,
    engine: playbackEngine,
    savedAt: now
  };

  try {
    localStorage.setItem('locktune_last_playback_state', JSON.stringify(state));
    localStorage.setItem('locktune_last_active_index', currentIndex);
  } catch (e) {}
}

window.addEventListener('beforeunload', () => {
  saveCurrentPlaybackState(true);
});

function restoreLastPlaybackSession() {
  try {
    const raw = localStorage.getItem('locktune_last_playback_state');
    if (!raw) return;
    const state = JSON.parse(raw);
    if (!state || !state.track) return;

    // Check if within 7 days
    if (Date.now() - state.savedAt > 7 * 24 * 60 * 60 * 1000) return;

    // If tracks are cached for this playlist, restore them
    if (state.playlistId) {
      try {
        const cached = JSON.parse(localStorage.getItem('locktune_tracks_' + state.playlistId) || 'null');
        if (cached && cached.length > 0) {
          playlistTracks = cached;
          currentPlaylistId = state.playlistId;
          updateQueueCountDisplay(playlistTracks.length);
          renderQueueList();
          setInputCardCollapsed(true);
        }
      } catch (e) {}
    }

    if (playlistTracks.length === 0) {
      playlistTracks = [state.track];
      currentPlaylistId = state.playlistId || null;
      updateQueueCountDisplay(1);
      renderQueueList();
    }

    currentIndex = state.currentIndex >= 0 && state.currentIndex < playlistTracks.length ? state.currentIndex : 0;
    const track = playlistTracks[currentIndex] || state.track;

    // Restore UI
    updateTrackUI(track);
    highlightActiveQueueItem(track.id);

    const current = state.currentTime || 0;
    const total = state.totalDuration || track.duration || 0;
    currentTimeEl.textContent = formatTime(current);
    totalDurationEl.textContent = formatTime(total);

    if (total > 0) {
      const pct = Math.min((current / total) * 100, 100);
      progressFill.style.width = `${pct}%`;
      progressThumb.style.left = `${pct}%`;
    }

    if (state.playlistUrl) {
      playlistUrlInput.value = state.playlistUrl;
    }

    // Set cue in audio (Tự động tải lại vị trí bài hát cũ, không cần banner tiếp tục nghe)
    if (playbackEngine === 'direct') {
      html5Audio.src = `/api/stream?v=${track.id}`;
      html5Audio.currentTime = current;
    }
  } catch (err) {
    console.error('Failed to restore session:', err);
  }
}

// ==========================================
// 11. Light / Dark Theme Switcher
// ==========================================
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeMoonIcon = document.getElementById('themeMoonIcon');
const themeSunIcon = document.getElementById('themeSunIcon');

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('locktune_theme', theme);
  if (theme === 'light') {
    if (themeMoonIcon) themeMoonIcon.style.display = 'none';
    if (themeSunIcon) themeSunIcon.style.display = 'block';
  } else {
    if (themeMoonIcon) themeMoonIcon.style.display = 'block';
    if (themeSunIcon) themeSunIcon.style.display = 'none';
  }
}

const savedTheme = localStorage.getItem('locktune_theme') || 'dark';
applyTheme(savedTheme);

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const nextTheme = current === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    showToast(nextTheme === 'light' ? '☀️ Đã bật chế độ Sáng (Light Mode)' : '🌙 Đã bật chế độ Tối (Dark Mode)', 'info');
  });
}

// Helpers
function updateStatus(text, isLive) {
  if (playerStatusText) playerStatusText.textContent = text;
  if (playerStatusBadge) {
    if (isLive) playerStatusBadge.classList.add('playing');
    else playerStatusBadge.classList.remove('playing');
  }
}

function formatTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(message, type = 'info') {
  // Toasts disabled
}

// Initial Boot
renderSavedPlaylists();
restoreLastPlaybackSession();

// ==========================================
// 12. iOS Mobile View Switcher & MiniPlayer (3 Tabs: Đang phát - Danh sách - Lời bài hát)
// ==========================================
const tabNowPlayingBtn = document.getElementById('tabNowPlayingBtn');
const mobileTabQueueBtn = document.getElementById('mobileTabQueueBtn');
const mobileTabLyricsBtn = document.getElementById('mobileTabLyricsBtn');
const playerGrid = document.querySelector('.player-grid');

const miniPlayerOpenDeck = document.getElementById('miniPlayerOpenDeck');
const miniPlayBtn = document.getElementById('miniPlayBtn');
const miniNextBtn = document.getElementById('miniNextBtn');

function switchMobileView(viewName) {
  // viewName: 'nowPlaying' | 'queue' | 'lyrics'
  if (tabNowPlayingBtn) tabNowPlayingBtn.classList.toggle('active', viewName === 'nowPlaying');
  if (mobileTabQueueBtn) mobileTabQueueBtn.classList.toggle('active', viewName === 'queue');
  if (mobileTabLyricsBtn) mobileTabLyricsBtn.classList.toggle('active', viewName === 'lyrics');

  if (!playerGrid) return;

  if (viewName === 'nowPlaying') {
    playerGrid.classList.remove('show-queue', 'show-lyrics');
    document.body.classList.remove('mobile-show-queue', 'mobile-show-lyrics');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (viewName === 'queue') {
    playerGrid.classList.add('show-queue');
    playerGrid.classList.remove('show-lyrics');
    document.body.classList.add('mobile-show-queue');
    document.body.classList.remove('mobile-show-lyrics');
    switchRightPanelTab('queue');
  } else if (viewName === 'lyrics') {
    playerGrid.classList.add('show-lyrics');
    playerGrid.classList.remove('show-queue');
    document.body.classList.add('mobile-show-lyrics');
    document.body.classList.remove('mobile-show-queue');
    switchRightPanelTab('lyrics');
  }
}

if (tabNowPlayingBtn) {
  tabNowPlayingBtn.addEventListener('click', () => switchMobileView('nowPlaying'));
}

if (mobileTabQueueBtn) {
  mobileTabQueueBtn.addEventListener('click', () => switchMobileView('queue'));
}

if (mobileTabLyricsBtn) {
  mobileTabLyricsBtn.addEventListener('click', () => switchMobileView('lyrics'));
}

if (miniPlayerOpenDeck && tabNowPlayingBtn) {
  miniPlayerOpenDeck.addEventListener('click', () => {
    switchMobileView('nowPlaying');
  });
}

if (miniPlayBtn) {
  miniPlayBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    playBtn.click();
  });
}

if (miniNextBtn) {
  miniNextBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    nextBtn.click();
  });
}

// ==========================================
// 13. Brand Logo (Chỉ sử dụng logo.png)
// ==========================================
const brandLogo = document.querySelector('.brand-logo');
if (brandLogo) brandLogo.src = 'logo.png';

// ==========================================
// 14. Real-Time Synchronized Lyrics Manager
// ==========================================
function updateOffsetDisplay() {
  if (lyricsOffsetVal) {
    const sign = lyricsOffsetSeconds > 0 ? '+' : '';
    lyricsOffsetVal.textContent = `${sign}${lyricsOffsetSeconds.toFixed(1)}s`;
    lyricsOffsetVal.style.color = lyricsOffsetSeconds !== 0 ? 'var(--primary)' : 'var(--text-secondary)';
  }
}
updateOffsetDisplay();

if (lyricsOffsetMinusBtn) {
  lyricsOffsetMinusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    lyricsOffsetSeconds = Math.round((lyricsOffsetSeconds - 0.5) * 10) / 10;
    localStorage.setItem('locktune_lyrics_offset', lyricsOffsetSeconds.toString());
    updateOffsetDisplay();
    currentActiveLyricIndex = -999; // trigger sync re-eval immediately
  });
}

if (lyricsOffsetPlusBtn) {
  lyricsOffsetPlusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    lyricsOffsetSeconds = Math.round((lyricsOffsetSeconds + 0.5) * 10) / 10;
    localStorage.setItem('locktune_lyrics_offset', lyricsOffsetSeconds.toString());
    updateOffsetDisplay();
    currentActiveLyricIndex = -999; // trigger sync re-eval immediately
  });
}

// User interaction flag for lyrics scroll: allows user to freely scroll, resumes auto-scroll after idle
if (lyricsContainer) {
  const onUserScroll = () => {
    isUserScrollingLyrics = true;
    if (userLyricsScrollTimeout) clearTimeout(userLyricsScrollTimeout);
    userLyricsScrollTimeout = setTimeout(() => {
      isUserScrollingLyrics = false;
    }, 2800); // Tự động đồng bộ cuộn lại sau 2.8s người dùng ngưng cuộn tay
  };
  lyricsContainer.addEventListener('wheel', onUserScroll, { passive: true });
  lyricsContainer.addEventListener('touchmove', onUserScroll, { passive: true });
}

function parseLRC(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.split('\n');
  const result = [];
  const timeRegex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/;

  for (const line of lines) {
    const match = timeRegex.exec(line.trim());
    if (match) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3] ? parseFloat('0.' + match[3]) : 0;
      const time = minutes * 60 + seconds + ms;
      const text = match[4].trim();
      if (text) {
        result.push({ time, text });
      }
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

async function loadLyricsForTrack(track) {
  if (!track || !lyricsCard) return;

  if (lyricsAbortController) {
    lyricsAbortController.abort();
  }
  lyricsAbortController = new AbortController();

  // Reset cuộn lên đầu và làm mới cờ thao tác người dùng
  isUserScrollingLyrics = false;
  if (userLyricsScrollTimeout) {
    clearTimeout(userLyricsScrollTimeout);
    userLyricsScrollTimeout = null;
  }
  currentParsedLyrics = [];
  currentActiveLyricIndex = -1;

  if (lyricsLoading) lyricsLoading.style.display = 'flex';
  if (lyricsContainer) {
    lyricsContainer.style.display = 'none';
    lyricsContainer.innerHTML = '';
    lyricsContainer.scrollTop = 0;
    lyricsContainer.scrollTo({ top: 0, behavior: 'instant' });
  }
  if (lyricsEmpty) lyricsEmpty.style.display = 'none';
  if (lyricsBadge) lyricsBadge.textContent = 'Đang tìm...';

  try {
    const query = `/api/lyrics?title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}&v=${encodeURIComponent(track.id || '')}&duration=${encodeURIComponent(track.duration || 0)}`;
    const res = await fetch(query, { signal: lyricsAbortController.signal });
    const data = await res.json();

    if (lyricsLoading) lyricsLoading.style.display = 'none';

    if (data.found && data.syncedLyrics) {
      currentParsedLyrics = parseLRC(data.syncedLyrics);
      if (currentParsedLyrics.length > 0) {
        if (lyricsBadge) {
          if (data.source === 'unison') {
            lyricsBadge.textContent = '✨ BetterLyrics';
          } else if (data.source === 'zingmp3') {
            lyricsBadge.textContent = '✨ Zing MP3';
          } else if (data.source === 'lrclib') {
            lyricsBadge.textContent = '✨ LRCLIB';
          } else {
            lyricsBadge.textContent = '✨ Đồng bộ';
          }
        }
        if (lyricsContainer) {
          lyricsContainer.innerHTML = currentParsedLyrics.map((item, idx) => {
            // Chia câu thành từng từ để quét karaoke từng từ chuẩn xác
            const words = item.text.split(/(\s+)/).filter(Boolean);
            const wordsHtml = words.map(w => {
              if (/^\s+$/.test(w)) return w;
              return `<span class="lyric-word">${escapeHtml(w)}</span>`;
            }).join('');

            return `
              <div class="lyric-line" data-index="${idx}" data-time="${item.time}">
                ${wordsHtml}
              </div>
            `;
          }).join('');

          lyricsContainer.querySelectorAll('.lyric-line').forEach(el => {
            el.addEventListener('click', () => {
              const seekTime = parseFloat(el.getAttribute('data-time'));
              if (!isNaN(seekTime)) {
                if (playbackEngine === 'direct') {
                  html5Audio.currentTime = seekTime;
                  html5Audio.play();
                } else if (ytPlayer && ytPlayer.seekTo) {
                  ytPlayer.seekTo(seekTime, true);
                  ytPlayer.playVideo();
                }
              }
            });
          });

          lyricsContainer.style.display = 'flex';
          lyricsContainer.scrollTop = 0;
          lyricsContainer.scrollTo({ top: 0, behavior: 'instant' });
          requestAnimationFrame(() => {
            if (lyricsContainer) {
              lyricsContainer.scrollTop = 0;
              lyricsContainer.scrollTo({ top: 0, behavior: 'instant' });
            }
          });
          return;
        }
      }
    }

    if (data.found && data.plainLyrics) {
      if (lyricsBadge) lyricsBadge.textContent = '📄 Lời bài hát';
      if (lyricsContainer) {
        lyricsContainer.innerHTML = `<div class="lyrics-plain">${escapeHtml(data.plainLyrics)}</div>`;
        lyricsContainer.style.display = 'flex';
        lyricsContainer.scrollTop = 0;
        lyricsContainer.scrollTo({ top: 0, behavior: 'instant' });
        requestAnimationFrame(() => {
          if (lyricsContainer) {
            lyricsContainer.scrollTop = 0;
            lyricsContainer.scrollTo({ top: 0, behavior: 'instant' });
          }
        });
        return;
      }
    }

    // Not found / Instrumental
    if (lyricsBadge) lyricsBadge.textContent = '🎵 Giai điệu';
    if (lyricsEmpty) lyricsEmpty.style.display = 'flex';
  } catch (err) {
    if (err.name === 'AbortError') return;
    if (lyricsLoading) lyricsLoading.style.display = 'none';
    if (lyricsBadge) lyricsBadge.textContent = '🎵 Giai điệu';
    if (lyricsEmpty) lyricsEmpty.style.display = 'flex';
  }
}

function startLyricsAnimation() {
  if (lyricsAnimFrame) return;
  function loop() {
    if (!isPlaying) {
      lyricsAnimFrame = null;
      return;
    }
    const current = playbackEngine === 'direct' 
      ? (html5Audio.currentTime || 0)
      : (ytPlayer && ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0);
    syncLyrics(current);
    lyricsAnimFrame = requestAnimationFrame(loop);
  }
  lyricsAnimFrame = requestAnimationFrame(loop);
}

function stopLyricsAnimation() {
  if (lyricsAnimFrame) {
    cancelAnimationFrame(lyricsAnimFrame);
    lyricsAnimFrame = null;
  }
}

function syncLyrics(rawCurrentTime) {
  if (!currentParsedLyrics || currentParsedLyrics.length === 0 || !lyricsContainer) return;

  // Áp dụng offset thời gian (tùy chỉnh nếu video YouTube có intro lệch so với bản nhạc audio gốc)
  const currentTime = Math.max(0, rawCurrentTime + lyricsOffsetSeconds);

  let activeIdx = -1;
  for (let i = 0; i < currentParsedLyrics.length; i++) {
    if (currentParsedLyrics[i].time <= currentTime) {
      activeIdx = i;
    } else {
      break;
    }
  }

  // Update line states (past, active, upcoming)
  if (activeIdx !== currentActiveLyricIndex) {
    currentActiveLyricIndex = activeIdx;
    const lines = lyricsContainer.querySelectorAll('.lyric-line');
    lines.forEach((el, idx) => {
      if (idx < activeIdx) {
        el.classList.remove('active');
        el.classList.add('past');
        el.style.removeProperty('--progress');
      } else if (idx === activeIdx) {
        el.classList.add('active');
        el.classList.remove('past');
      } else {
        el.classList.remove('active');
        el.classList.remove('past');
        el.style.removeProperty('--progress');
      }
    });

    // Tự động cuộn mượt mà theo câu đang hát (trung tâm vùng nhìn của lyrics container)
    if (!isUserScrollingLyrics) {
      if (activeIdx >= 0) {
        const activeElement = lyricsContainer.querySelector(`.lyric-line[data-index="${activeIdx}"]`);
        if (activeElement) {
          const containerHeight = lyricsContainer.clientHeight;
          const lineOffsetTop = activeElement.offsetTop;
          const lineHeight = activeElement.clientHeight;
          const targetScrollTop = lineOffsetTop - (containerHeight / 2) + (lineHeight / 2);
          
          lyricsContainer.scrollTo({
            top: Math.max(0, targetScrollTop),
            behavior: 'smooth'
          });
        }
      } else {
        // Chưa vào câu hát đầu tiên (đoạn dạo nhạc intro) -> luôn cuộn giữ ở đầu trang
        lyricsContainer.scrollTo({
          top: 0,
          behavior: 'smooth'
        });
      }
    }
  }

  // Hiệu ứng chữ chạy chạy Karaoke mượt mà từng từ (Better Lyrics / Apple Music style)
  if (activeIdx >= 0 && activeIdx < currentParsedLyrics.length) {
    const currentLine = currentParsedLyrics[activeIdx];
    const nextLine = currentParsedLyrics[activeIdx + 1];
    const lineDuration = nextLine ? Math.max(0.6, nextLine.time - currentLine.time) : 4.0;
    const elapsed = currentTime - currentLine.time;
    const progressRatio = Math.min(1, Math.max(0, elapsed / lineDuration));

    const activeEl = lyricsContainer.querySelector(`.lyric-line[data-index="${activeIdx}"]`);
    if (activeEl) {
      const words = activeEl.querySelectorAll('.lyric-word');
      const totalWords = words.length;

      if (totalWords > 0) {
        // Tính từ hiện tại đang hát
        const activeWordIndex = Math.min(totalWords - 1, Math.floor(progressRatio * totalWords));
        const wordProgress = (progressRatio * totalWords) - activeWordIndex;

        words.forEach((w, wIdx) => {
          if (wIdx < activeWordIndex) {
            w.classList.add('word-past');
            w.classList.remove('word-active');
            w.style.removeProperty('--word-fill');
          } else if (wIdx === activeWordIndex) {
            w.classList.add('word-active');
            w.classList.remove('word-past');
            w.style.setProperty('--word-fill', `${Math.min(100, Math.max(0, wordProgress * 100)).toFixed(1)}%`);
          } else {
            w.classList.remove('word-active');
            w.classList.remove('word-past');
            w.style.removeProperty('--word-fill');
          }
        });
      }
    }
  }
}

// Tab Switching: Danh sách phát & Lời bài hát
function switchRightPanelTab(tabName) {
  if (tabName === 'lyrics') {
    if (tabQueueBtn) tabQueueBtn.classList.remove('active');
    if (tabLyricsBtn) tabLyricsBtn.classList.add('active');
    if (panelQueue) {
      panelQueue.classList.remove('active');
      panelQueue.style.display = 'none';
    }
    if (panelLyrics) {
      panelLyrics.classList.add('active');
      panelLyrics.style.display = 'flex';
    }
    if (clearQueueBtn) clearQueueBtn.style.display = 'none';
    if (refreshLyricsBtn) refreshLyricsBtn.style.display = 'inline-flex';
    if (lyricsToggleBtn) lyricsToggleBtn.classList.add('active');

    // Sau khi tab lyrics hiện ra, cuộn ngay tới câu đang phát
    if (currentActiveLyricIndex >= 0 && lyricsContainer) {
      const activeEl = lyricsContainer.querySelector(`.lyric-line[data-index="${currentActiveLyricIndex}"]`);
      if (activeEl) {
        const cHeight = lyricsContainer.clientHeight;
        lyricsContainer.scrollTo({
          top: Math.max(0, activeEl.offsetTop - (cHeight / 2) + (activeEl.clientHeight / 2)),
          behavior: 'smooth'
        });
      }
    }
  } else {
    // Default: 'queue'
    if (tabQueueBtn) tabQueueBtn.classList.add('active');
    if (tabLyricsBtn) tabLyricsBtn.classList.remove('active');
    if (panelQueue) {
      panelQueue.classList.add('active');
      panelQueue.style.display = 'flex';
    }
    if (panelLyrics) {
      panelLyrics.classList.remove('active');
      panelLyrics.style.display = 'none';
    }
    if (clearQueueBtn) clearQueueBtn.style.display = 'inline-flex';
    if (refreshLyricsBtn) refreshLyricsBtn.style.display = 'none';
    if (lyricsToggleBtn) lyricsToggleBtn.classList.remove('active');
    setTimeout(() => scrollActiveTrackIntoView(true), 50);
  }
}

// Khởi tạo trạng thái ban đầu: hiện Queue, ẩn Lyrics
switchRightPanelTab('queue');

if (tabQueueBtn) {
  tabQueueBtn.addEventListener('click', () => switchRightPanelTab('queue'));
}

if (tabLyricsBtn) {
  tabLyricsBtn.addEventListener('click', () => switchRightPanelTab('lyrics'));
}

// Toggle Lyrics Button on Player Controls: switches to Lyrics tab on Right Panel
if (lyricsToggleBtn) {
  lyricsToggleBtn.addEventListener('click', () => {
    const isMobile = window.innerWidth <= 900;
    if (isMobile) {
      // Trên mobile chuyển tab hoặc cuộn tới
      const mobileTabs = document.querySelectorAll('.mobile-tab-btn');
      if (mobileTabs[1]) mobileTabs[1].click(); // chuyển sang tab Queue/Lyrics
      switchRightPanelTab('lyrics');
    } else {
      const isCurrentlyLyrics = tabLyricsBtn && tabLyricsBtn.classList.contains('active');
      switchRightPanelTab(isCurrentlyLyrics ? 'queue' : 'lyrics');
    }
  });
}

if (refreshLyricsBtn) {
  refreshLyricsBtn.addEventListener('click', () => {
    if (currentIndex >= 0 && playlistTracks[currentIndex]) {
      loadLyricsForTrack(playlistTracks[currentIndex]);
      showToast('Đang làm mới lời bài hát...', 'info');
    }
  });
}
