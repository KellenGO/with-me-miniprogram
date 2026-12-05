const voice = require('../../utils/timeline-voice.js');
const theme = require('../../utils/theme.js');

Component({
  properties: {
    src: { type: String, value: '' },
    duration: { type: Number, value: 0 },
    name: { type: String, value: '' },
    myTint: { type: String, value: 'oat' },
    dark: { type: Boolean, value: false },
    compact: { type: Boolean, value: false },
  },

  data: {
    isCurrent: false,
    isPlaying: false,
    isLoading: false,
    currentSec: 0,
    totalSec: 0,
    currentText: '00:00',
    totalText: '00:00',
    sliderMax: 1,
    sliderValue: 0,
    displayName: '留声',
    sliderColor: theme.getTheme('oat').primary,
  },

  lifetimes: {
    attached: function () {
      this._seeking = false;
      this.syncSliderColor(this.data.myTint, this.data.dark);
      this.syncDisplayName(this.data.name);
      this._unsub = voice.subscribe((playback) => {
        this._lastPlayback = playback;
        this.applyPlaybackState(playback);
      });
    },
    detached: function () {
      if (this._unsub) {
        this._unsub();
        this._unsub = null;
      }
    },
  },

  observers: {
    'src, duration': function () {
      this.applyPlaybackState(this._lastPlayback || voice.getState());
    },
    name: function (name) {
      this.syncDisplayName(name);
    },
    'myTint, dark': function (myTint, dark) {
      this.syncSliderColor(myTint, dark);
    },
  },

  methods: {
    syncDisplayName: function (name) {
      const clean = voice.sanitizeName(name || '');
      this.setData({ displayName: clean || '留声' });
    },

    syncSliderColor: function (myTint, dark) {
      const matched = theme.THEME_LIST.filter(function (t) { return t.tint === myTint; })[0];
      const baseColor = matched ? matched.primary : theme.getTheme('oat').primary;
      this.setData({ sliderColor: dark ? '#F5EFE2' : baseColor });
    },

    applyPlaybackState: function (playback) {
      const src = this.data.src || '';
      const propDur = voice.sanitizeDuration(this.data.duration);
      const isCurrent = Boolean(src && playback && playback.src === src);
      const isPlaying = Boolean(isCurrent && playback.playing);
      const isLoading = Boolean(isCurrent && playback.loading);
      const playerDur = isCurrent ? voice.sanitizeDuration(playback.duration) : 0;
      const totalSec = playerDur || propDur;
      const currentSec = this._seeking
        ? this.data.currentSec
        : (isCurrent ? Math.min(totalSec || 600, Math.max(0, Math.floor(Number(playback.currentTime) || 0))) : 0);

      if (isCurrent && playback.error && this._lastErr !== playback.error) {
        this._lastErr = playback.error;
        wx.showToast({ title: playback.error, icon: 'none' });
      } else if (!isCurrent || !playback.error) {
        this._lastErr = '';
      }

      const sliderMax = Math.max(1, totalSec || 1);
      const sliderValue = totalSec > 0 ? Math.min(sliderMax, currentSec) : 0;

      this.setData({
        isCurrent: isCurrent,
        isPlaying: isPlaying,
        isLoading: isLoading,
        currentSec: currentSec,
        totalSec: totalSec,
        currentText: voice.formatDuration(currentSec),
        totalText: totalSec > 0 ? voice.formatDuration(totalSec) : '00:00',
        sliderMax: sliderMax,
        sliderValue: sliderValue,
      });
    },

    onTogglePlay: function () {
      const src = this.data.src;
      if (!src) {
        wx.showToast({ title: '音频加载失败', icon: 'none' });
        return;
      }
      voice.togglePlayback(src, this.data.duration);
    },

    onSeekChanging: function (e) {
      const val = Math.max(0, Math.floor(Number(e && e.detail && e.detail.value) || 0));
      this._seeking = true;
      this.setData({
        currentSec: val,
        currentText: voice.formatDuration(val),
        sliderValue: val,
      });
    },

    onSeekChange: function (e) {
      this._seeking = false;
      const src = this.data.src;
      if (!src) return;
      const val = Math.max(0, Math.floor(Number(e && e.detail && e.detail.value) || 0));
      const state = voice.getState();
      if (state.src !== src) {
        voice.togglePlayback(src, this.data.duration);
      }
      voice.seekPlayback(src, val);
    },
  },
});
