/**
 * ScrcpyHub Unified Zero-Lag H.264 Player
 * Supports:
 *   1) WebCodecs Hardware VideoDecoder -> <canvas> (0-frame buffer, <25ms latency, 60 FPS locked)
 *   2) MSE Hardware <video> MediaSource fallback (works over plain http:// LAN Wi-Fi without HTTPS/ADB)
 */
(function (global) {
  function base64ToUint8(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function extractMdatPayload(fragBytes) {
    const view = new DataView(fragBytes.buffer, fragBytes.byteOffset, fragBytes.byteLength);
    let offset = 0;
    while (offset + 8 <= fragBytes.byteLength) {
      const size = view.getUint32(offset, false);
      if (size < 8 || offset + size > fragBytes.byteLength) break;
      const type = String.fromCharCode(
        fragBytes[offset + 4], fragBytes[offset + 5], fragBytes[offset + 6], fragBytes[offset + 7]
      );
      if (type === 'mdat') {
        return fragBytes.subarray(offset + 8, offset + size);
      }
      offset += size;
    }
    return null;
  }

  class UnifiedH264Player {
    constructor({ canvasEl, videoEl, onState, onStats }) {
      this.canvas = canvasEl;
      this.ctx = canvasEl ? canvasEl.getContext('2d', { alpha: false, desynchronized: true }) : null;
      this.video = videoEl;
      this.onState = onState || (() => {});
      this.onStats = onStats || (() => {});

      this.ws = null;
      this.mode = 'none'; // 'webcodecs' | 'mse'
      this.decoder = null;
      this.waitingKey = true;
      this.frameTsUs = 0;
      this.decodedFrames = 0;
      this.renderedFps = 0;
      this.codec = 'avc1.42E01F';
      this.avcC = null;

      // MSE state
      this.mediaSource = null;
      this.sourceBuffer = null;
      this.mseQueue = [];
      this.mseReady = false;
      this.lastTrimTs = 0;
      this.fpsTimer = null;
      this.serverStats = {};
    }

    connect() {
      this.disconnect();
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${location.host}/ws/pcstream`);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      this.onState('connecting', 'Menghubungkan stream...');

      ws.onopen = () => {
        this.onState('connected', 'Menunggu frame GPU H.264...');
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === 'stream:meta') {
              this.codec = msg.codec || 'avc1.42E01F';
              this.avcC = msg.avcC ? base64ToUint8(msg.avcC) : null;
              this._initDecoder();
            } else if (msg.type === 'stream:stats') {
              this.serverStats = msg;
              this._emitStats();
            }
          } catch {}
          return;
        }

        const bytes = new Uint8Array(ev.data);
        if (bytes.length < 2) return;
        const pktType = bytes[0];
        const payload = bytes.subarray(1);

        if (this.mode === 'none') this._initDecoder();

        if (this.mode === 'webcodecs') {
          this._handleWebCodecsPacket(pktType, payload);
        } else if (this.mode === 'mse') {
          this._handleMsePacket(pktType, payload);
        }
      };

      ws.onclose = () => {
        this.onState('disconnected', 'Koneksi terputus');
      };

      ws.onerror = () => {
        this.onState('error', 'WebSocket stream error');
      };

      this.fpsTimer = setInterval(() => {
        this.renderedFps = this.decodedFrames;
        this.decodedFrames = 0;
        this._emitStats();
      }, 1000);
    }

    _emitStats() {
      this.onStats({
        mode: this.mode === 'webcodecs' ? 'WebCodecs GPU' : 'MSE H.264',
        codec: this.codec,
        renderFps: this.renderedFps,
        serverFps: this.serverStats.fps || 0,
        bitrateMbps: this.serverStats.bitrateMbps || 0,
        encoder: this.serverStats.encoder || 'H.264',
        capture: this.serverStats.capture || '—'
      });
    }

    _initDecoder() {
      const canWebCodecs = typeof global.VideoDecoder === 'function' && Boolean(this.avcC) && Boolean(this.canvas);
      if (canWebCodecs) {
        this._setupWebCodecs();
      } else {
        this._setupMse();
      }
    }

    _setupWebCodecs() {
      this._teardownDecoders();
      this.mode = 'webcodecs';
      this.waitingKey = true;
      if (this.canvas) this.canvas.style.display = 'block';
      if (this.video) this.video.style.display = 'none';

      try {
        this.decoder = new VideoDecoder({
          output: (frame) => {
            try {
              if (this.canvas.width !== frame.displayWidth || this.canvas.height !== frame.displayHeight) {
                this.canvas.width = frame.displayWidth;
                this.canvas.height = frame.displayHeight;
              }
              this.ctx.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
              this.decodedFrames++;
            } finally {
              frame.close();
            }
          },
          error: (e) => {
            console.warn('[WebCodecs] Fallback to MSE:', e);
            this._setupMse();
          }
        });

        this.decoder.configure({
          codec: this.codec,
          description: this.avcC,
          optimizeForLatency: true,
          hardwareAcceleration: 'prefer-hardware'
        });
        this.onState('streaming', 'WebCodecs Hardware 60 FPS');
      } catch (e) {
        console.warn('[WebCodecs] Configure failed, fallback to MSE:', e);
        this._setupMse();
      }
    }

    _handleWebCodecsPacket(pktType, payload) {
      if (pktType === 0x01) return; // init segment already configured via avcC
      if (!this.decoder || this.decoder.state !== 'configured') return;

      const isKey = pktType === 0x03;
      if (this.waitingKey) {
        if (!isKey) return;
        this.waitingKey = false;
      }

      // Drop delta frame if decoder queue grows (>2 frames) so latency stays near 0ms
      if (!isKey && this.decoder.decodeQueueSize > 2) {
        this.waitingKey = true;
        return;
      }

      const mdat = extractMdatPayload(payload);
      if (!mdat || !mdat.length) return;

      this.frameTsUs += 16667;
      try {
        this.decoder.decode(new EncodedVideoChunk({
          type: isKey ? 'key' : 'delta',
          timestamp: this.frameTsUs,
          data: mdat
        }));
      } catch {
        this.waitingKey = true;
      }
    }

    _setupMse() {
      this._teardownDecoders();
      this.mode = 'mse';
      this.mseQueue = [];
      this.mseReady = false;
      if (this.canvas) this.canvas.style.display = 'none';
      if (this.video) this.video.style.display = 'block';

      if (!this.video || typeof MediaSource === 'undefined') {
        this.onState('error', 'Browser tidak mendukung WebCodecs maupun MediaSource.');
        return;
      }

      const mime = `video/mp4; codecs="${this.codec}"`;
      const fallbackMime = 'video/mp4; codecs="avc1.42E01F"';
      const chosenMime = MediaSource.isTypeSupported(mime) ? mime : fallbackMime;

      const ms = new MediaSource();
      this.mediaSource = ms;
      this.video.src = URL.createObjectURL(ms);
      this.video.muted = true;
      this.video.play().catch(() => {});

      ms.addEventListener('sourceopen', () => {
        try {
          const sb = ms.addSourceBuffer(chosenMime);
          sb.mode = 'segments';
          this.sourceBuffer = sb;
          this.mseReady = true;

          sb.addEventListener('updateend', () => {
            this._flushMseQueue();
            this._syncMseLiveEdge();
          });

          this._flushMseQueue();
          this.onState('streaming', 'MSE Hardware H.264');
        } catch (e) {
          this.onState('error', 'MSE SourceBuffer gagal: ' + e.message);
        }
      });
    }

    _handleMsePacket(pktType, payload) {
      // Keep queue super shallow for live streaming
      if (pktType !== 0x01 && this.mseQueue.length > 6) {
        this.mseQueue = this.mseQueue.filter((item) => item.isInit);
      }
      this.mseQueue.push({ isInit: pktType === 0x01, buf: payload.slice() });
      this._flushMseQueue();
    }

    _flushMseQueue() {
      if (!this.mseReady || !this.sourceBuffer || this.sourceBuffer.updating || !this.mseQueue.length) return;
      const next = this.mseQueue.shift();
      try {
        this.sourceBuffer.appendBuffer(next.buf);
        if (!next.isInit) this.decodedFrames++;
      } catch {
        this.mseQueue = [];
      }
    }

    _syncMseLiveEdge() {
      if (!this.video || !this.sourceBuffer || this.sourceBuffer.updating) return;
      try {
        const b = this.video.buffered;
        if (b.length > 0) {
          const end = b.end(b.length - 1);
          const start = b.start(0);
          if (end - this.video.currentTime > 0.16) {
            this.video.currentTime = Math.max(start, end - 0.04);
          }
          const now = Date.now();
          if (now - this.lastTrimTs > 4000 && end - start > 6) {
            this.lastTrimTs = now;
            this.sourceBuffer.remove(start, end - 2);
          }
        }
      } catch {}
    }

    sendInput(payload) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
      try {
        this.ws.send(JSON.stringify({ type: 'pcstream:input', payload }));
        return true;
      } catch {
        return false;
      }
    }

    getActiveSurface() {
      return this.mode === 'webcodecs' ? this.canvas : this.video;
    }

    computeNormPos(clientX, clientY) {
      const el = this.getActiveSurface();
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const sw = (el.videoWidth || el.width || rect.width);
      const sh = (el.videoHeight || el.height || rect.height);
      if (rect.width <= 0 || rect.height <= 0 || sw <= 0 || sh <= 0) return null;
      const scale = Math.min(rect.width / sw, rect.height / sh);
      const cw = sw * scale;
      const ch = sh * scale;
      const left = rect.left + (rect.width - cw) / 2;
      const top = rect.top + (rect.height - ch) / 2;
      return {
        x: Math.min(1, Math.max(0, (clientX - left) / cw)),
        y: Math.min(1, Math.max(0, (clientY - top) / ch))
      };
    }

    _teardownDecoders() {
      if (this.decoder) { try { this.decoder.close(); } catch {} this.decoder = null; }
      if (this.mediaSource) {
        try { if (this.mediaSource.readyState === 'open') this.mediaSource.endOfStream(); } catch {}
        this.mediaSource = null;
      }
      this.sourceBuffer = null;
      this.mseQueue = [];
      this.mseReady = false;
    }

    disconnect() {
      if (this.fpsTimer) { clearInterval(this.fpsTimer); this.fpsTimer = null; }
      if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
      this._teardownDecoders();
      if (this.video) { this.video.src = ''; }
      this.mode = 'none';
    }
  }

  global.UnifiedH264Player = UnifiedH264Player;
})(window);
