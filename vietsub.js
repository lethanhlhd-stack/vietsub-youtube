(() => {
  const languages = {
    en: 'Tiếng Anh', ja: 'Tiếng Nhật', ko: 'Tiếng Hàn',
    zh: 'Tiếng Trung (giản thể)', 'zh-Hant': 'Tiếng Trung (phồn thể)',
    fr: 'Tiếng Pháp', de: 'Tiếng Đức', es: 'Tiếng Tây Ban Nha',
    ru: 'Tiếng Nga', th: 'Tiếng Thái', id: 'Tiếng Indonesia',
    pt: 'Tiếng Bồ Đào Nha', hi: 'Tiếng Hindi', ar: 'Tiếng Ả Rập',
    bg: 'Tiếng Bulgaria', bn: 'Tiếng Bengal', cs: 'Tiếng Séc',
    da: 'Tiếng Đan Mạch', el: 'Tiếng Hy Lạp', fi: 'Tiếng Phần Lan',
    hr: 'Tiếng Croatia', it: 'Tiếng Ý', iw: 'Tiếng Hebrew',
    kn: 'Tiếng Kannada', lt: 'Tiếng Litva', mr: 'Tiếng Marathi',
    nl: 'Tiếng Hà Lan', no: 'Tiếng Na Uy',
    pl: 'Tiếng Ba Lan', ro: 'Tiếng Romania', sk: 'Tiếng Slovakia',
    sl: 'Tiếng Slovenia', sv: 'Tiếng Thụy Điển', ta: 'Tiếng Tamil',
    te: 'Tiếng Telugu', tr: 'Tiếng Thổ Nhĩ Kỳ', uk: 'Tiếng Ukraina',
    vi: 'Tiếng Việt (CC đã dịch)'
  };

  const host = document.createElement('div');
  host.id = 'vietsub-controls';
  const panel = host.attachShadow({ mode: 'closed' });
  panel.innerHTML = `
    <style>
      :host{display:block;margin:12px 0;color:#f1f6ff;font:14px/1.5 system-ui,sans-serif}
      details{border-radius:12px;background:#101725;border:1px solid #29384e}
      summary{padding:10px 14px;cursor:pointer;font-weight:700;color:#86f4ce}
      section{padding:0 14px 14px}p{margin:0 0 10px;color:#d1dae8}
      .row{display:flex;align-items:center;gap:9px 14px;flex-wrap:wrap}
      select,button{font:inherit;border-radius:7px;padding:5px 8px}
      select{background:#18243a;color:inherit;border:1px solid #485b79}
      button{border:0;background:#86f4ce;color:#101725;font-weight:700;cursor:pointer}
      input{accent-color:#54dbad}
      #status{min-height:1.5em;margin:8px 0 0}
    </style>
    <details>
      <summary>Vietsub</summary>
      <section>
        <p>Bật CC trên YouTube và chọn đúng ngôn ngữ của phụ đề đang hiển thị.</p>
        <div class="row">
          <label>Ngôn ngữ CC <select id="language"></select></label>
          <label><input id="show" type="checkbox" checked> Hiện Vietsub</label>
          <label><input id="read" type="checkbox"> Đọc tiếng Việt</label>
          <button id="toggle" type="button">Bắt đầu</button>
        </div>
        <p id="status" role="status"></p>
      </section>
    </details>`;
  const language = panel.querySelector('#language');
  for (const [code, name] of Object.entries(languages)) {
    language.add(new Option(name, code));
  }
  const show = panel.querySelector('#show');
  const read = panel.querySelector('#read');
  const toggle = panel.querySelector('#toggle');
  const status = panel.querySelector('#status');
  const overlay = document.createElement('div');
  overlay.className = 'vietsub-overlay';
  overlay.lang = 'vi';
  overlay.hidden = true;

  let player;
  let video;
  let watchId;
  let active = false;
  let translator;
  let generation = 0;
  let translating = false;
  let currentCue = '';
  let displayedCue = '';
  let lastSpoken = '';
  let utterance;
  const cache = new Map();
  let lastCueAt = 0;

  function clearDisplay() {
    overlay.hidden = true;
    overlay.textContent = '';
    player?.classList.remove('vietsub-showing');
    displayedCue = '';
  }

  function cancelSpeech() {
    if (!utterance) return;
    utterance = undefined;
    speechSynthesis.cancel();
  }

  function resetPlayback() {
    clearDisplay();
    cancelSpeech();
    currentCue = '';
    lastSpoken = '';
    lastCueAt = Date.now();
  }

  function stop(message = '') {
    generation += 1;
    active = false;
    translating = false;
    translator?.destroy();
    translator = undefined;
    cache.clear();
    resetPlayback();
    toggle.textContent = 'Bắt đầu';
    language.disabled = false;
    status.textContent = message;
  }

  async function start() {
    const session = ++generation;
    const sourceLanguage = language.value;
    toggle.textContent = 'Dừng';
    language.disabled = true;
    status.textContent = 'Đang chuẩn bị…';
    try {
      if (sourceLanguage !== 'vi') {
        if (!globalThis.Translator) {
          throw new Error('Chrome chưa hỗ trợ dịch trên thiết bị. Hãy dùng Chrome mới hoặc chọn CC tiếng Việt trong YouTube rồi chọn Tiếng Việt ở đây.');
        }
        const instance = await Translator.create({
          sourceLanguage,
          targetLanguage: 'vi',
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', (event) => {
              if (session === generation) {
                status.textContent = 'Đang tải mô hình dịch ' + Math.round(event.loaded * 100) + '%…';
              }
            });
          }
        });
        if (session !== generation) {
          instance.destroy();
          return;
        }
        translator = instance;
      }
      lastCueAt = Date.now();
      active = true;
      status.textContent = 'Đang chờ phụ đề từ YouTube…';
    } catch (error) {
      if (session !== generation) return;
      const fallback = 'Không khởi tạo được dịch trên Chrome. Kiểm tra kết nối khi tải mô hình, hoặc dùng CC tiếng Việt của YouTube.';
      stop(error.name === 'Error' ? error.message : fallback);
    }
  }

  function speak(text) {
    const voice = speechSynthesis.getVoices().find((entry) => /^vi(?:[-_]|$)/i.test(entry.lang));
    if (!voice) {
      status.textContent = 'Chrome chưa có giọng đọc tiếng Việt. Vietsub vẫn có thể hiển thị.';
      return;
    }
    cancelSpeech();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = 'vi-VN';
    speech.voice = voice;
    const finish = () => {
      if (utterance === speech) utterance = undefined;
    };
    speech.onend = finish;
    speech.onerror = () => {
      if (utterance === speech) status.textContent = 'Không phát được giọng đọc tiếng Việt.';
      finish();
    };
    utterance = speech;
    speechSynthesis.speak(speech);
  }

  function render(text) {
    if (show.checked && displayedCue !== text) {
      overlay.textContent = text;
      overlay.hidden = false;
      player.classList.add('vietsub-showing');
      displayedCue = text;
    }
    if (read.checked && !video.paused && !video.seeking && lastSpoken !== text) {
      lastSpoken = text;
      speak(text);
    }
  }

  function readCaption() {
    return Array.from(player.querySelectorAll('.ytp-caption-window-container .caption-window'))
      .map((window) => Array.from(window.querySelectorAll('.ytp-caption-segment'))
        .map((segment) => segment.textContent.trim()).filter(Boolean).join(' '))
      .filter(Boolean).join('\n');
  }

  function updatePlayer() {
    const id = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
    const nextPlayer = id ? document.querySelector('#movie_player') : null;
    const nextVideo = nextPlayer?.querySelector('video') ?? null;
    if (id !== watchId || nextVideo !== video || nextPlayer !== player) {
      stop();
      overlay.remove();
      video?.removeEventListener?.('seeking', resetPlayback);
      video?.removeEventListener?.('pause', cancelSpeech);
      watchId = id;
      player = nextPlayer || null;
      video = nextVideo || null;
      player?.append(overlay);
      video?.addEventListener('seeking', resetPlayback);
      video?.addEventListener('pause', cancelSpeech);
    }
    if (!id) {
      host.remove();
      return;
    }
    const below = document.querySelector('ytd-watch-flexy #below');
    if (below && host.parentNode !== below) below.prepend(host);
  }

  async function tick() {
    updatePlayer();
    if (!active || !video) return;
    if (player.classList.contains('ad-showing') || video.seeking || video.ended) {
      resetPlayback();
      return;
    }
    const cue = readCaption();
    currentCue = cue;
    if (!cue) {
      clearDisplay();
      if (Date.now() - lastCueAt > 6000) {
        status.textContent = 'Đang chờ CC. Kiểm tra video có phụ đề và nút CC đang bật.';
        lastSpoken = '';
      }
      return;
    }
    lastCueAt = Date.now();
    const known = translator ? cache.get(cue) : cue;
    if (known) {
      if (status.textContent.startsWith('Đang chờ')) status.textContent = 'Đang chạy.';
      render(known);
      return;
    }
    clearDisplay();
    if (translating) return;
    translating = true;
    const session = generation;
    try {
      const result = (await translator.translate(cue)).trim();
      if (session !== generation) return;
      if (result) {
        if (cache.size >= 300) cache.delete(cache.keys().next().value);
        cache.set(cue, result);
        if (currentCue === cue && readCaption() === cue && !video.seeking) {
          status.textContent = 'Đang chạy.';
          render(result);
        }
      }
    } catch {
      if (session === generation) stop('Chrome không dịch được phụ đề này. Nhấn Bắt đầu để thử lại.');
    } finally {
      if (session === generation) translating = false;
    }
  }

  toggle.addEventListener('click', () => {
    if (toggle.textContent === 'Dừng') stop();
    else if (video) void start();
    else status.textContent = 'Đang chờ trình phát video.';
  });
  show.addEventListener('change', () => { if (!show.checked) clearDisplay(); });
  read.addEventListener('change', () => {
    lastSpoken = '';
    if (!read.checked) cancelSpeech();
    else speechSynthesis.getVoices();
  });
  window.addEventListener('yt-navigate-finish', updatePlayer);
  window.setInterval(tick, 180);
})();