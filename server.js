const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

let ZingMp3 = null;
try {
  const zingPkg = require('zingmp3-api-full');
  ZingMp3 = zingPkg.ZingMp3;
} catch (e) {
  console.warn('zingmp3-api-full not available, fallback to other providers');
}

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = fs.existsSync(path.join(__dirname, 'public')) 
  ? path.join(__dirname, 'public') 
  : __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function findYtDlp() {
  const localBin = path.join(__dirname, 'yt-dlp');
  if (fs.existsSync(localBin)) return localBin;
  if (fs.existsSync('/usr/local/bin/yt-dlp')) return '/usr/local/bin/yt-dlp';
  if (fs.existsSync('/usr/bin/yt-dlp')) return '/usr/bin/yt-dlp';
  return null;
}

function getCookiesArgs() {
  const possiblePaths = [
    process.env.COOKIES_PATH,
    '/etc/secrets/cookies.txt',
    path.join(__dirname, 'cookies.txt'),
    path.join(process.cwd(), 'cookies.txt')
  ];
  for (const p of possiblePaths) {
    if (p && fs.existsSync(p)) {
      return ['--cookies', p];
    }
  }
  return [];
}

function runYtDlp(args, options, callback) {
  const cookieArgs = getCookiesArgs();
  const allArgs = [...cookieArgs, ...args];
  const bin = findYtDlp();
  if (bin) {
    return execFile(bin, allArgs, options, callback);
  }
  const cmd = process.platform === 'win32' ? 'python' : 'python3';
  return execFile(cmd, ['-m', 'yt_dlp', ...allArgs], options, callback);
}

function spawnYtDlp(args, options) {
  const cookieArgs = getCookiesArgs();
  const allArgs = [...cookieArgs, ...args];
  const bin = findYtDlp();
  if (bin) {
    return spawn(bin, allArgs, options);
  }
  const cmd = process.platform === 'win32' ? 'python' : 'python3';
  return spawn(cmd, ['-m', 'yt_dlp', ...allArgs], options);
}

async function fetchPipedAudioStream(videoId) {
  const instances = [
    'https://pipedapi.kavin.rocks',
    'https://api.piped.privacy.com.de',
    'https://pipedapi.leptons.xyz',
    'https://pipedapi.moomoo.me'
  ];
  for (const base of instances) {
    try {
      const res = await fetch(`${base}/streams/${videoId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(3000)
      });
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

async function fetchInvidiousAudioStream(videoId) {
  const instances = [
    'https://inv.tux.pizza',
    'https://invidious.nerdvpn.de',
    'https://yewtu.be',
    'https://invidious.projectsegfau.lt'
  ];
  for (const base of instances) {
    try {
      const res = await fetch(`${base}/api/v1/videos/${videoId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(3000)
      });
      if (!res.ok) continue;
      const data = await res.json();
      const formats = data.adaptiveFormats || data.formatStreams || [];
      const audio = formats.find(f => f.type?.includes('audio/mp4') || f.container === 'm4a') || formats.find(f => f.type?.includes('audio/'));
      if (audio && audio.url) {
        return audio.url;
      }
    } catch (_) {}
  }
  return null;
}

function getStreamUrl(videoId, callback) {
  const cached = streamUrlCache.get(videoId);
  if (cached && (Date.now() - cached.time < 3 * 60 * 60 * 1000)) {
    return callback(null, cached.url);
  }

  let finished = false;
  const finish = (err, url, source) => {
    if (finished) return;
    if (url) {
      finished = true;
      streamUrlCache.set(videoId, { url, time: Date.now() });
      console.log(`[STREAM] Đã lấy stream URL thành công từ [${source || 'unknown'}]: ${videoId}`);
      return callback(null, url);
    }
    if (err) {
      finished = true;
      return callback(err);
    }
  };

  // 1. ƯU TIÊN SỐ 1: yt-dlp binary (độ tin cậy và chất lượng cao nhất)
  const pyArgs = [
    '-f', 'ba[ext=m4a]/ba/b',
    '-g',
    '--no-playlist',
    '--no-warnings',
    '--force-ipv4',
    '--no-check-certificates',
    '--extractor-args', 'youtube:player_client=android,web',
    `https://www.youtube.com/watch?v=${videoId}`
  ];

  runYtDlp(pyArgs, { timeout: 15000 }, (err, stdout) => {
    if (!err && stdout) {
      const directUrl = stdout.trim().split('\n').find(l => l.startsWith('http'));
      if (directUrl) {
        return finish(null, directUrl, 'yt-dlp');
      }
    }
    console.log(`[STREAM] yt-dlp không phản hồi kịp hoặc lỗi (${err ? err.message : 'no url'}), kích hoạt fallback Piped/Invidious cho ${videoId}`);
    // Fallback sang Piped / Invidious
    fetchPipedAudioStream(videoId).then(pUrl => {
      if (pUrl) return finish(null, pUrl, 'Piped API');
      fetchInvidiousAudioStream(videoId).then(iUrl => {
        if (iUrl) return finish(null, iUrl, 'Invidious API');
        if (!finished) finish(new Error('All stream engines failed'));
      }).catch(e => { if (!finished) finish(e); });
    }).catch(() => {
      fetchInvidiousAudioStream(videoId).then(iUrl => {
        if (iUrl) return finish(null, iUrl, 'Invidious API');
        if (!finished) finish(new Error('All stream engines failed'));
      }).catch(e => { if (!finished) finish(e); });
    });
  });

  // Watchdog an toàn: Sau 3.5s nếu yt-dlp chưa hoàn tất, kích hoạt song song Piped/Invidious để tránh đứng nhạc
  setTimeout(() => {
    if (!finished) {
      console.log(`[STREAM] yt-dlp đang tải > 3.5s, thử Piped/Invidious song song cho ${videoId}`);
      fetchPipedAudioStream(videoId).then(pUrl => {
        if (pUrl) finish(null, pUrl, 'Piped API (Fast Fallback)');
      }).catch(() => {});
    }
  }, 3500);
}

function fallbackStreamSpawn(videoId, req, res) {
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  console.log(`[FALLBACK STREAM] Chạy yt-dlp stdout: ${videoId}`);

  const pyArgs = [
    '-f', 'ba[ext=m4a]/ba/b',
    '--no-playlist',
    '--no-warnings',
    '--force-ipv4',
    '--no-check-certificates',
    '--extractor-args', 'youtube:player_client=android',
    '-o', '-',
    videoUrl
  ];

  let ytProcess;
  try {
    ytProcess = spawnYtDlp(pyArgs);
  } catch (err) {
    console.warn(`[FALLBACK STREAM] spawn error:`, err);
    fetchPipedAudioStream(videoId).then(pUrl => {
      if (pUrl && !res.headersSent) {
        res.writeHead(302, { 'Location': pUrl });
        res.end();
      }
    });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'audio/mp4',
    'Transfer-Encoding': 'chunked',
    'Accept-Ranges': 'none',
    'Cache-Control': 'no-cache'
  });

  ytProcess.stdout.pipe(res);

  ytProcess.on('error', async (err) => {
    console.warn(`[FALLBACK STREAM] yt-dlp error:`, err.message);
    if (!res.headersSent) {
      const pipedUrl = await fetchPipedAudioStream(videoId);
      if (pipedUrl) {
        res.writeHead(302, { 'Location': pipedUrl });
        res.end();
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Streaming error');
    }
  });

  req.on('close', () => {
    if (!ytProcess.killed) ytProcess.kill('SIGTERM');
  });
}

// In-memory caches to speed up repeated queries
const playlistCache = new Map();
const streamUrlCache = new Map();
const lyricsCache = new Map();

async function fetchZingLyrics(queryTitle, queryArtist) {
  if (!ZingMp3) return null;
  try {
    const cleanQ = `${queryTitle} ${queryArtist}`.trim();
    const searchRes = await ZingMp3.search(cleanQ);
    const songs = searchRes?.data?.songs;
    if (!Array.isArray(songs) || songs.length === 0) return null;

    // Lấy top 3 bài để tìm bài nào có lời
    const candidates = songs.slice(0, 3);
    for (const s of candidates) {
      if (!s.encodeId) continue;
      const lyricRes = await ZingMp3.getLyric(s.encodeId);
      const data = lyricRes?.data;
      if (!data) continue;

      // 1. Kiểm tra cấu trúc sentences (word-by-word timestamps chuẩn của Zing)
      if (Array.isArray(data.sentences) && data.sentences.length > 0) {
        let lrc = '';
        for (const sentence of data.sentences) {
          if (!sentence.words || sentence.words.length === 0) continue;
          const firstWord = sentence.words[0];
          const startMs = firstWord.startTime || 0;
          const totalSeconds = startMs / 1000;
          const m = Math.floor(totalSeconds / 60);
          const sec = Math.floor(totalSeconds % 60);
          const ms = Math.floor((totalSeconds % 1) * 100);
          const timeStr = `[${m < 10 ? '0' : ''}${m}:${sec < 10 ? '0' : ''}${sec}.${ms < 10 ? '0' : ''}${ms}]`;
          const text = sentence.words.map(w => w.data).join(' ').trim();
          if (text) {
            lrc += `${timeStr} ${text}\n`;
          }
        }
        if (lrc.length > 30) {
          return {
            found: true,
            source: 'zingmp3',
            trackName: s.title,
            artistName: s.artistsNames,
            syncedLyrics: lrc
          };
        }
      }

      // 2. Kiểm tra link file .lrc trực tiếp từ Zing
      if (data.file) {
        try {
          const fileRes = await fetch(data.file);
          const fileText = await fileRes.text();
          if (fileText && fileText.length > 30 && fileText.includes('[')) {
            return {
              found: true,
              source: 'zingmp3',
              trackName: s.title,
              artistName: s.artistsNames,
              syncedLyrics: fileText
            };
          }
        } catch (_) {}
      }
    }
  } catch (err) {
    console.error('ZingMp3 lyrics fetch error:', err.message);
  }
  return null;
}

// Chuyển đổi định dạng TTML (XML) của Better Lyrics Unison sang LRC tiêu chuẩn
function ttmlToLrc(ttmlString) {
  if (!ttmlString) return '';
  const pRegex = /<p[^>]*begin=["']([^"']+)["'][^>]*>([\s\S]*?)<\/p>/gi;
  const lrcLines = [];
  let match;

  while ((match = pRegex.exec(ttmlString)) !== null) {
    const rawTime = match[1].trim();
    let rawText = match[2];

    rawText = rawText
      .replace(/<br\s*[\/]?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .trim();

    if (!rawText) continue;

    let totalSeconds = 0;
    if (rawTime.endsWith('ms')) {
      totalSeconds = parseFloat(rawTime) / 1000;
    } else if (rawTime.endsWith('s')) {
      totalSeconds = parseFloat(rawTime);
    } else {
      const parts = rawTime.split(':').map(parseFloat);
      if (parts.length === 3) {
        totalSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
      } else if (parts.length === 2) {
        totalSeconds = parts[0] * 60 + parts[1];
      } else {
        totalSeconds = parseFloat(rawTime) || 0;
      }
    }

    const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const seconds = (totalSeconds % 60).toFixed(2).padStart(5, '0');
    lrcLines.push(`[${minutes}:${seconds}] ${rawText}`);
  }

  return lrcLines.join('\n');
}

// Lấy lời bài hát đồng bộ từ Unison (Better Lyrics community API)
async function fetchUnisonLyrics(videoId, songTitle, artist, duration = 0) {
  try {
    const params = new URLSearchParams();
    if (videoId) params.append('v', videoId);
    if (songTitle) params.append('song', songTitle);
    if (artist) params.append('artist', artist);
    if (duration > 0) params.append('duration', Math.round(duration));

    const url = `https://unison.betterlyrics.org/lyrics?${params.toString()}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'LockTune-Web/1.0 (https://github.com)'
      },
      signal: AbortSignal.timeout(4500)
    });

    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.success || !json.data) return null;

    const data = json.data;
    const format = (data.format || '').toLowerCase();
    const rawLyrics = data.lyrics || '';

    if (!rawLyrics) return null;

    let synced = null;
    let plain = null;

    if (format === 'lrc') {
      synced = rawLyrics;
    } else if (format === 'ttml') {
      synced = ttmlToLrc(rawLyrics);
    } else {
      plain = rawLyrics;
    }

    if (synced && synced.length > 20) {
      return {
        found: true,
        source: 'unison',
        trackName: data.song || songTitle,
        artistName: data.artist || artist,
        syncedLyrics: synced
      };
    } else if (plain && plain.length > 20) {
      return {
        found: true,
        source: 'unison',
        trackName: data.song || songTitle,
        artistName: data.artist || artist,
        plainLyrics: plain
      };
    }
  } catch (err) {
    // console.warn('Unison fetch error:', err.message);
  }
  return null;
}

function fetchYouTubeSubtitles(videoId, callback) {
  const pyArgs = [
    '--skip-download',
    '--write-auto-subs',
    '--write-subs',
    '--sub-lang', 'vi,en',
    '--sub-format', 'json3/vtt',
    '--no-warnings',
    '--extractor-args', 'youtube:player_client=android,web',
    '--print', '%(subtitles)j',
    '--print', '%(automatic_captions)j',
    `https://www.youtube.com/watch?v=${videoId}`
  ];

  runYtDlp(pyArgs, { maxBuffer: 5 * 1024 * 1024, timeout: 12000 }, async (err, stdout) => {
    if (err || !stdout) {
      return callback({ found: false });
    }

    try {
      const lines = stdout.trim().split('\n');
      for (const line of lines) {
        if (!line.startsWith('{')) continue;
        const json = JSON.parse(line);
        const trackKey = json.vi ? 'vi' : (json.en ? 'en' : Object.keys(json)[0]);
        if (trackKey && Array.isArray(json[trackKey])) {
          const json3Format = json[trackKey].find(x => x.ext === 'json3') || json[trackKey][0];
          if (json3Format && json3Format.url) {
            const subRes = await fetch(json3Format.url);
            const contentType = subRes.headers.get('content-type') || '';
            const rawText = await subRes.text();

            // Đảm bảo phản hồi thực sự là JSON trước khi parse, tránh lỗi HTML trang lỗi/chặn
            if (!rawText.trim().startsWith('{') || (!contentType.includes('json') && rawText.includes('<html'))) {
              continue;
            }

            const subData = JSON.parse(rawText);
            if (subData.events && Array.isArray(subData.events)) {
              let lrc = '';
              for (const ev of subData.events) {
                if (!ev.segs || typeof ev.tStartMs === 'undefined') continue;
                const text = ev.segs.map(s => s.utf8).join('').trim();
                if (!text || text === '\n') continue;
                const totalSeconds = ev.tStartMs / 1000;
                const m = Math.floor(totalSeconds / 60);
                const s = Math.floor(totalSeconds % 60);
                const ms = Math.floor((totalSeconds % 1) * 100);
                const timeStr = `[${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}.${ms < 10 ? '0' : ''}${ms}]`;
                lrc += `${timeStr} ${text}\n`;
              }
              if (lrc.length > 20) {
                return callback({ found: true, source: 'youtube', syncedLyrics: lrc });
              }
            }
          }
        }
      }
    } catch (e) {
      console.error('Error parsing youtube subtitles:', e.message);
    }
    callback({ found: false });
  });
}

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

function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

async function fetchInnerTubeMix(listId, videoId) {
  const seedId = videoId || (listId && listId.startsWith('RD') && listId.length >= 13 ? listId.slice(2) : '');
  if (!seedId) return null;

  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20240315.00.00',
            hl: 'vi',
            gl: 'VN'
          }
        },
        videoId: seedId,
        playlistId: listId
      }),
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) return null;
    const json = await res.json();
    const playlist = json?.contents?.twoColumnWatchNextResults?.playlist?.playlist
      || json?.contents?.singleColumnWatchNextResults?.playlist?.playlist;
    const items = playlist?.contents;
    if (Array.isArray(items) && items.length > 0) {
      const entries = [];
      for (const item of items) {
        const r = item?.playlistPanelVideoRenderer;
        if (!r || !r.videoId) continue;
        const title = r.title?.simpleText || r.title?.runs?.[0]?.text || 'Track';
        const artist = r.shortBylineText?.runs?.[0]?.text || 'YouTube';
        const durationText = r.lengthText?.simpleText || '0:00';
        let duration = 0;
        if (durationText) {
          const parts = durationText.split(':').map(Number);
          if (parts.length === 2) duration = parts[0] * 60 + parts[1];
          else if (parts.length === 3) duration = parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
        entries.push({
          id: r.videoId,
          title: title,
          artist: artist,
          duration: duration,
          thumbnail: r.thumbnail?.thumbnails?.[0]?.url || `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`
        });
      }
      if (entries.length > 1) {
        return {
          title: playlist.title || 'YouTube Mix',
          entries
        };
      }
    }
  } catch (err) {
    console.warn('[INNERTUBE] Mix error:', err.message);
  }
  return null;
}

async function fetchPipedMix(seedVideoId) {
  if (!seedVideoId) return null;
  const instances = [
    'https://pipedapi.kavin.rocks',
    'https://api.piped.privacy.com.de',
    'https://pipedapi.leptons.xyz',
    'https://pipedapi.moomoo.me'
  ];
  for (const base of instances) {
    try {
      const res = await fetch(`${base}/streams/${seedVideoId}`, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) continue;
      const data = await res.json();
      const entries = [];
      if (data.title) {
        entries.push({
          id: seedVideoId,
          title: data.title,
          artist: data.uploader || 'YouTube',
          duration: data.duration || 0,
          thumbnail: data.thumbnailUrl || `https://i.ytimg.com/vi/${seedVideoId}/hqdefault.jpg`
        });
      }
      if (Array.isArray(data.relatedStreams)) {
        for (const r of data.relatedStreams) {
          const vId = r.url?.replace('/watch?v=', '') || r.id;
          if (!vId) continue;
          entries.push({
            id: vId,
            title: r.title || 'Track',
            artist: r.uploaderName || 'YouTube',
            duration: r.duration || 0,
            thumbnail: r.thumbnail || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`
          });
        }
      }
      if (entries.length > 1) {
        return {
          title: `YouTube Mix - ${data.title || ''}`,
          entries
        };
      }
    } catch (_) {}
  }
  return null;
}

async function fetchInvidiousPlaylist(listId) {
  const instances = [
    'https://yt.chocolatemoo53.com',
    'https://inv.tux.pizza',
    'https://invidious.nerdvpn.de',
    'https://yewtu.be',
    'https://invidious.projectsegfau.lt'
  ];
  for (const base of instances) {
    try {
      const res = await fetch(`${base}/api/v1/playlists/${listId}`, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data.videos) && data.videos.length > 0) {
        return {
          title: data.title || 'YouTube Playlist',
          entries: data.videos.map((v, idx) => ({
            id: v.videoId,
            title: v.title || `Track ${idx + 1}`,
            artist: v.author || 'YouTube',
            duration: v.lengthSeconds || 0,
            thumbnail: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`
          }))
        };
      }
    } catch (_) {}
  }
  return null;
}

async function fetchPipedPlaylist(listId) {
  const instances = [
    'https://pipedapi.kavin.rocks',
    'https://api.piped.privacy.com.de',
    'https://pipedapi.leptons.xyz'
  ];
  for (const base of instances) {
    try {
      const res = await fetch(`${base}/playlists/${listId}`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data.relatedStreams) && data.relatedStreams.length > 0) {
        return {
          title: data.name || 'YouTube Playlist',
          entries: data.relatedStreams.map((e, idx) => ({
            id: e.url?.replace('/watch?v=', '') || e.id,
            title: e.title || `Track ${idx + 1}`,
            artist: e.uploaderName || 'YouTube',
            duration: e.duration || 0,
            thumbnail: e.thumbnail || `https://i.ytimg.com/vi/${e.url?.replace('/watch?v=', '')}/hqdefault.jpg`
          }))
        };
      }
    } catch (_) {}
  }
  return null;
}

function fetchPlaylistViaScrape(targetUrl, listId, callback) {
  let called = false;
  const safeCallback = (err, result) => {
    if (called) return;
    called = true;
    callback(err, result);
  };

  const req = https.get(targetUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      'Cookie': 'CONSENT=YES+1'
    }
  }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      return fetchPlaylistViaScrape(res.headers.location, listId, safeCallback);
    }
    let html = '';
    res.on('data', chunk => { html += chunk; });
    res.on('end', () => {
      try {
        const match = html.match(/var ytInitialData = ({.*?});<\/script>/s) || html.match(/ytInitialData\s*=\s*({.+?});/);
        if (!match) {
          return safeCallback(new Error('ytInitialData not found'));
        }
        const data = JSON.parse(match[1]);
        const entries = [];

        // 1. YouTube Mix / Radio (RD...) in watch page
        const watchPlaylist = data?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents;
        if (Array.isArray(watchPlaylist)) {
          for (const item of watchPlaylist) {
            const renderer = item?.playlistPanelVideoRenderer;
            if (!renderer || !renderer.videoId) continue;
            const title = renderer.title?.simpleText || renderer.title?.runs?.[0]?.text || 'Track';
            const artist = renderer.shortBylineText?.runs?.[0]?.text || 'YouTube';
            entries.push({
              id: renderer.videoId,
              title: title,
              artist: artist,
              duration: 0,
              thumbnail: `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`
            });
          }
        }

        // 2. Standard Playlist (PL...) in browse page
        if (entries.length === 0) {
          const browseItems = data?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0]?.playlistVideoListRenderer?.contents;
          if (Array.isArray(browseItems)) {
            for (const item of browseItems) {
              const renderer = item?.playlistVideoRenderer;
              if (!renderer || !renderer.videoId) continue;
              const title = renderer.title?.runs?.[0]?.text || 'Track';
              const artist = renderer.shortBylineText?.runs?.[0]?.text || 'YouTube';
              const duration = parseInt(renderer.lengthSeconds, 10) || 0;
              entries.push({
                id: renderer.videoId,
                title: title,
                artist: artist,
                duration: duration,
                thumbnail: `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`
              });
            }
          }
        }

        if (entries.length === 0) {
          return safeCallback(new Error('No entries extracted'));
        }

        const title = data?.metadata?.playlistMetadataRenderer?.title || 'YouTube Mix';
        safeCallback(null, { title, entries });
      } catch (err) {
        safeCallback(err);
      }
    });
  });

  req.on('error', err => safeCallback(err));
  req.setTimeout(10000, () => {
    req.destroy();
    safeCallback(new Error('Scrape timeout'));
  });
}

const server = http.createServer((req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  const isApi = pathname.startsWith('/api/') || pathname.startsWith('/api');
  const isPlaylist = pathname === '/api/playlist' || pathname.endsWith('/playlist') || (isApi && url.searchParams.has('list'));
  const isStream = pathname === '/api/stream' || pathname.endsWith('/stream') || (isApi && url.searchParams.has('v') && !url.searchParams.has('title') && !url.searchParams.has('list'));
  const isThumb = pathname === '/api/thumb' || pathname.endsWith('/thumb');
  const isLyrics = pathname === '/api/lyrics' || pathname.endsWith('/lyrics') || (isApi && url.searchParams.has('title') && !url.searchParams.has('list'));
  const isZing = pathname === '/api/zing-lyrics' || pathname.endsWith('/zing-lyrics');
  const isHealth = pathname === '/api/health' || pathname.endsWith('/health');
  const isOembed = pathname === '/api/oembed' || pathname.endsWith('/oembed');

  if (isOembed) {
    const videoId = url.searchParams.get('v');
    if (!videoId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing "v" parameter' }));
      return;
    }
    (async () => {
      try {
        const ytRes = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
        if (ytRes.ok) {
          const odata = await ytRes.json();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ title: odata.title, artist: odata.author_name }));
          return;
        }
      } catch (_) {}
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Track info not found' }));
    })();
    return;
  }

  // ==========================================
  // API 1: /api/playlist?list=PLAYLIST_ID
  // Fetches full tracklist without downloading
  // ==========================================
  if (isPlaylist) {
    const listId = url.searchParams.get('list');
    const videoId = url.searchParams.get('v');
    if (!listId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing "list" parameter' }));
      return;
    }

    const cacheKey = `${listId}_${videoId || ''}`;
    if (playlistCache.has(cacheKey)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(playlistCache.get(cacheKey)));
      return;
    }

    if (CURATED_PRESETS[listId]) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(CURATED_PRESETS[listId]));
      return;
    }

    const effectiveVideoId = videoId || (listId.startsWith('RD') && listId.length >= 13 ? listId.slice(2) : '');

    (async () => {
      // 1. Với Playlist thông thường (PL...): ƯU TIÊN SỐ 1 LÀ YT-DLP
      if (!listId.startsWith('RD')) {
        const playlistUrl = `https://www.youtube.com/playlist?list=${listId}`;
        console.log(`[PLAYLIST] Ưu tiên số 1: Quét danh sách bằng yt-dlp: ${playlistUrl}`);
        const ytResult = await new Promise(resolve => {
          const pyArgs = [
            '--flat-playlist',
            '--yes-playlist',
            '-J',
            '--no-warnings',
            '--force-ipv4',
            '--no-check-certificates',
            '--extractor-args', 'youtube:player_client=android,web',
            playlistUrl
          ];
          runYtDlp(pyArgs, { maxBuffer: 15 * 1024 * 1024, timeout: 20000 }, (err, stdout) => {
            if (!err && stdout) {
              try {
                const data = JSON.parse(stdout);
                const entries = (data.entries || []).map((e, idx) => ({
                  id: e.id,
                  title: e.title || `Track ${idx + 1}`,
                  artist: e.uploader || e.channel || 'YouTube',
                  duration: e.duration || 0,
                  thumbnail: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`
                })).filter(e => e.id);
                if (entries.length > 0) {
                  return resolve({
                    title: data.title || 'YouTube Playlist',
                    entries
                  });
                }
              } catch (_) {}
            }
            resolve(null);
          });
        });

        if (ytResult && ytResult.entries.length > 0) {
          console.log(`[PLAYLIST] yt-dlp thành công! Tìm thấy ${ytResult.entries.length} bài hát.`);
          playlistCache.set(cacheKey, ytResult);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(ytResult));
          return;
        }
        console.log(`[PLAYLIST] yt-dlp không đọc được playlist (có thể do private hoặc 403), thử tiếp các API Engine...`);
      }

      // 2. YouTube Mix (RD...): Quét trực tiếp bằng InnerTube API
      if (listId.startsWith('RD')) {
        console.log(`[MIX] Quét Mix qua InnerTube: ${listId} (seed: ${effectiveVideoId})`);
        const mixData = await fetchInnerTubeMix(listId, effectiveVideoId);
        if (mixData && mixData.entries.length > 1) {
          console.log(`[MIX] InnerTube thành công, tìm thấy ${mixData.entries.length} bài!`);
          playlistCache.set(cacheKey, mixData);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(mixData));
          return;
        }

        // Thử Piped Mix
        if (effectiveVideoId) {
          console.log(`[MIX] Fallback sang Piped Mix cho seed: ${effectiveVideoId}`);
          const pipedMix = await fetchPipedMix(effectiveVideoId);
          if (pipedMix && pipedMix.entries.length > 1) {
            console.log(`[MIX] Piped Mix thành công, tìm thấy ${pipedMix.entries.length} bài!`);
            playlistCache.set(cacheKey, pipedMix);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(pipedMix));
            return;
          }
        }
      }

      // 3. Thử Invidious Playlist API (cho PL... hoặc Mix)
      const invidiousData = await fetchInvidiousPlaylist(listId);
      if (invidiousData && invidiousData.entries.length > 0) {
        playlistCache.set(cacheKey, invidiousData);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(invidiousData));
        return;
      }

      // 4. Thử Piped Playlist API
      const pipedData = await fetchPipedPlaylist(listId);
      if (pipedData && pipedData.entries.length > 0) {
        playlistCache.set(cacheKey, pipedData);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(pipedData));
        return;
      }

      // 5. Nếu vẫn chưa có danh sách mà có seed VideoId: thử fetchPipedMix
      if (effectiveVideoId) {
        const pipedMix = await fetchPipedMix(effectiveVideoId);
        if (pipedMix && pipedMix.entries.length > 1) {
          playlistCache.set(cacheKey, pipedMix);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(pipedMix));
          return;
        }
      }

      // 3. Fallback sang yt-dlp
      const playlistUrl = `https://www.youtube.com/playlist?list=${listId}`;
      console.log(`[PLAYLIST] Quét danh sách: ${playlistUrl}`);
      const pyArgs = [
        '--flat-playlist',
        '--yes-playlist',
        '-J',
        '--no-warnings',
        '--force-ipv4',
        '--no-check-certificates',
        '--extractor-args', 'youtube:player_client=android',
        playlistUrl
      ];

      runYtDlp(pyArgs, { maxBuffer: 10 * 1024 * 1024, timeout: 25000 }, (err, stdout, stderr) => {
        if (!err && stdout) {
          try {
            const data = JSON.parse(stdout);
            const result = {
              title: data.title || 'YouTube Playlist',
              entries: (data.entries || []).map((e, idx) => ({
                id: e.id,
                title: e.title || `Track ${idx + 1}`,
                artist: e.uploader || e.channel || 'YouTube',
                duration: e.duration || 0,
                thumbnail: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`
              }))
            };
            if (result.entries.length > 0) {
              playlistCache.set(cacheKey, result);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
              return;
            }
          } catch (_) {}
        }

        // 4. Fallback cuối cùng
        fetchPlaylistViaScrape(playlistUrl, listId, (scrapeErr, scrapeResult) => {
          if (res.headersSent) return;
          if (scrapeResult && scrapeResult.entries && scrapeResult.entries.length > 0) {
            playlistCache.set(cacheKey, scrapeResult);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(scrapeResult));
            return;
          }
          if (effectiveVideoId) {
            const seedResult = {
              title: 'YouTube Playlist',
              entries: [{
                id: effectiveVideoId,
                title: 'Bài hát đang phát',
                artist: 'YouTube',
                duration: 0,
                thumbnail: `https://i.ytimg.com/vi/${effectiveVideoId}/hqdefault.jpg`
              }]
            };
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(seedResult));
            return;
          }
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Failed to fetch playlist info' }));
        });
      });
    })().catch(err => {
      console.error('Playlist Handler Error:', err.message);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error' }));
      }
    });
    return;
  }

  // ==========================================
  // API 2: /api/stream?v=VIDEO_ID
  // Full HTTP Range Proxy with 206 Partial Content Support
  // Allows INSTANT, BUFFERLESS SEEKING to any second!
  // ==========================================
  if (isStream) {
    const videoId = url.searchParams.get('v');
    if (!videoId) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing "v" parameter');
      return;
    }

    getStreamUrl(videoId, (err, directUrl) => {
      if (err || !directUrl) {
        console.error(`[STREAM ERROR] Không lấy được URL stream:`, err);
        fallbackStreamSpawn(videoId, req, res);
        return;
      }

      // Proxy request with Range support
      const proxyHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      };
      if (req.headers.range) {
        proxyHeaders['Range'] = req.headers.range;
      }

      try {
        const parsedTarget = new URL(directUrl);
        const proxyReq = https.request(parsedTarget, {
          method: 'GET',
          headers: proxyHeaders
        }, (proxyRes) => {
          const resHeaders = {
            'Content-Type': proxyRes.headers['content-type'] || 'audio/mp4',
            'Accept-Ranges': 'bytes',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache'
          };

          if (proxyRes.headers['content-range']) {
            resHeaders['Content-Range'] = proxyRes.headers['content-range'];
          }
          if (proxyRes.headers['content-length']) {
            resHeaders['Content-Length'] = proxyRes.headers['content-length'];
          }

          res.writeHead(proxyRes.statusCode, resHeaders);
          proxyRes.pipe(res);

          proxyRes.on('error', (e) => {
            // Khi người dùng tua (seek) hoặc đổi bài, browser chủ động đóng socket
            // (code 'ECONNRESET' hoặc 'ERR_STREAM_PREMATURE_CLOSE'), đây là hành vi bình thường của thẻ audio
            if (e.code !== 'ECONNRESET' && e.code !== 'ERR_STREAM_PREMATURE_CLOSE' && e.message !== 'aborted') {
              console.error('[PROXY STREAM ERROR]:', e.message);
            }
          });
        });

        proxyReq.on('error', (e) => {
          if (e.code !== 'ECONNRESET' && e.code !== 'ERR_STREAM_PREMATURE_CLOSE' && e.message !== 'aborted') {
            console.error('[PROXY REQ ERROR]:', e.message);
            if (!res.headersSent) {
              fallbackStreamSpawn(videoId, req, res);
            }
          }
        });

        req.on('close', () => {
          try {
            proxyReq.destroy();
          } catch (_) {}
        });

        res.on('error', (e) => {
          if (e.code !== 'ECONNRESET') {
            console.error('[CLIENT RES ERROR]:', e.message);
          }
        });

        proxyReq.end();
      } catch (e) {
        fallbackStreamSpawn(videoId, req, res);
      }
    });
    return;
  }

  // ==========================================
  // API: /api/thumb?v=VIDEO_ID
  // Proxy thumbnail for same-origin canvas color extraction
  // ==========================================
  if (isThumb) {
    const videoId = url.searchParams.get('v');
    if (!videoId) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing v');
      return;
    }
    const targetUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    https.get(targetUrl, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 200, {
        'Content-Type': proxyRes.headers['content-type'] || 'image/jpeg',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400'
      });
      proxyRes.pipe(res);
    }).on('error', () => {
      res.writeHead(502);
      res.end('Thumb proxy error');
    });
    return;
  }

  // ==========================================
  // API 3: /api/lyrics?title=...&artist=...&v=...
  // Fetches synced LRC lyrics or plain lyrics from LRCLIB / YouTube
  // ==========================================
  if (isLyrics) {
    const title = (url.searchParams.get('title') || '').trim();
    const artist = (url.searchParams.get('artist') || '').trim();
    const videoId = (url.searchParams.get('v') || '').trim();
    const duration = parseFloat(url.searchParams.get('duration')) || 0;

    if (!title && !videoId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing title or videoId' }));
      return;
    }

    const cacheKey = `${videoId}_${title}_${artist}`;
    if (lyricsCache.has(cacheKey)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(lyricsCache.get(cacheKey)));
      return;
    }

    // Clean title for search: strip '(Official MV)', '[Audio]', 'ft. ...', 'feat. ...', etc.
    let cleanTitle = title
      .replace(/\s*[\(\[](official\s*(music\s*)?video|audio|mv|visualizer|remix|hd|4k|lyric(s)?(\s*video)?)[\)\]]/gi, '')
      .replace(/\s*-\s*(official\s*(music\s*)?video|audio|mv|visualizer).*/gi, '')
      .replace(/\s*(ft\.|feat\.|featuring).*$/gi, '')
      .trim();

    // Multi-source Lyrics Engine:
    // 1. Zing MP3 (Chất lượng phòng thu số 1 cho nhạc Việt, chuẩn từng từ)
    // 2. Unison (Better Lyrics crowdsourced database, chuẩn xác theo videoId)
    // 3. LRCLIB (Quốc tế & US-UK/K-Pop)
    // 4. YouTube Subtitles (Phụ đề chính thức từ YouTube)
    (async () => {
      // 1. Thử Zing MP3 trước
      const zingResult = await fetchZingLyrics(cleanTitle, artist);
      if (zingResult && zingResult.syncedLyrics) {
        lyricsCache.set(cacheKey, zingResult);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(zingResult));
        return;
      }

      // 2. Thử Unison (Better Lyrics community)
      const unisonResult = await fetchUnisonLyrics(videoId, cleanTitle, artist, duration);
      if (unisonResult && (unisonResult.syncedLyrics || unisonResult.plainLyrics)) {
        lyricsCache.set(cacheKey, unisonResult);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(unisonResult));
        return;
      }

      // 3. Thử LRCLIB
      try {
        const query = encodeURIComponent(`${cleanTitle} ${artist}`.trim());
        const r = await fetch(`https://lrclib.net/api/search?q=${query}`);
        if (r.ok) {
          const text = await r.text();
          if (text.trim().startsWith('[') || text.trim().startsWith('{')) {
            const data = JSON.parse(text);
            let match = null;
            if (Array.isArray(data) && data.length > 0) {
              match = data.find(x => x.syncedLyrics) || data[0];
            }
            if (match && (match.syncedLyrics || match.plainLyrics)) {
              const result = {
                found: true,
                source: 'lrclib',
                trackName: match.trackName,
                artistName: match.artistName,
                syncedLyrics: match.syncedLyrics || null,
                plainLyrics: match.plainLyrics || null
              };
              lyricsCache.set(cacheKey, result);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
              return;
            }
          }
        }
      } catch (err) {
        console.warn('LRCLIB fetch error:', err.message);
      }

      // 3. Thử YouTube Subtitles (Fallback cuối)
      if (videoId) {
        fetchYouTubeSubtitles(videoId, (subResult) => {
          lyricsCache.set(cacheKey, subResult);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(subResult));
        });
      } else {
        const notFound = { found: false };
        lyricsCache.set(cacheKey, notFound);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(notFound));
      }
    })().catch(err => {
      console.error('Lyrics Pipeline Error:', err.message);
      if (videoId) {
        fetchYouTubeSubtitles(videoId, (subResult) => {
          lyricsCache.set(cacheKey, subResult);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(subResult));
        });
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ found: false }));
      }
    });
    return;
  }

  // ==========================================
  // Static File Serving
  // ==========================================
  let reqPath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(path.join(PUBLIC_DIR, reqPath));

  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(safePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache, must-revalidate' : 'public, max-age=86400'
    });
    fs.createReadStream(safePath).pipe(res);
  });
});

if (!process.env.VERCEL) {
  server.listen(PORT, '0.0.0.0', () => {
    const ips = getLocalIpAddresses();
    console.log(`\n======================================================`);
    console.log(`  🎵 LockTune Web - Trình phát nhạc YouTube Playlist  `);
    console.log(`  ⚡ Hỗ trợ: Stream Audio Trực Tiếp Zero-Disk (yt-dlp) `);
    console.log(`======================================================`);
    console.log(`> Máy tính (Local):      http://localhost:${PORT}`);
    ips.forEach(ip => {
      console.log(`> iPhone / Điện thoại:  http://${ip}:${PORT}`);
    });
    console.log(`======================================================\n`);
  });

  process.on('SIGTERM', () => {
    console.log('Received SIGTERM, closing server gracefully...');
    server.close(() => {
      console.log('Server stopped.');
      process.exit(0);
    });
  });

  process.on('SIGINT', () => {
    console.log('Received SIGINT, closing server gracefully...');
    server.close(() => {
      process.exit(0);
    });
  });
}

module.exports = server;
