import { AppError, toAppError } from './errors';

// Microphone access is requested only from the Record button and released as soon as recording stops.

export interface Recording {
  blob: Blob;
  mime: string;
  seconds: number;
}

const MIME_CANDIDATES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

export function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? '';
}

export class MicRecorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  level = 0;
  private analyser: AnalyserNode | null = null;
  private actx: AudioContext | null = null;

  async start(): Promise<void> {
    if (!window.isSecureContext) throw new AppError('insecure-context');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new AppError('mic-unsupported');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      throw toAppError(e, 'mic-denied');
    }
    const mime = pickMime();
    try {
      this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    } catch {
      this.release();
      throw new AppError('mic-unsupported');
    }
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    this.startedAt = performance.now();
    try {
      this.actx = new AudioContext();
      const srcNode = this.actx.createMediaStreamSource(this.stream);
      this.analyser = this.actx.createAnalyser();
      this.analyser.fftSize = 512;
      srcNode.connect(this.analyser);
    } catch {
      /* the level meter is optional */
    }
  }

  get elapsed() {
    return this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  readLevel(): number {
    if (!this.analyser) return 0;
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let p = 0;
    for (const v of buf) p = Math.max(p, Math.abs(v));
    return (this.level = p);
  }

  stop(): Promise<Recording> {
    const rec = this.rec;
    const seconds = this.elapsed;
    if (!rec) return Promise.reject(new AppError('mic-unsupported'));
    return new Promise((resolve) => {
      rec.onstop = () => {
        const mime = rec.mimeType || pickMime() || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mime });
        this.release();
        resolve({ blob, mime, seconds });
      };
      try {
        rec.stop();
      } catch {
        this.release();
        resolve({ blob: new Blob(this.chunks), mime: rec.mimeType, seconds });
      }
      // Stop tracks right away so the browser's recording indicator turns off promptly.
      this.stream?.getTracks().forEach((t) => t.stop());
    });
  }

  /** Stop every microphone track and audio node. Safe to call more than once. */
  release() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.rec && this.rec.state !== 'inactive') {
      try {
        this.rec.stop();
      } catch {
        /* ignore */
      }
    }
    this.rec = null;
    this.analyser = null;
    this.actx?.close().catch(() => undefined);
    this.actx = null;
    this.startedAt = 0;
  }
}
