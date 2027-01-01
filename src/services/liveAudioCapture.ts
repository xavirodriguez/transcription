import captureWorkletUrl from '../workers/audio/audioCapture.worklet.ts?worker&url';
import {
  PolyphaseFirResampler,
  TARGET_SAMPLE_RATE,
  validateResampledPcm16k,
} from './audioResampler';
import { AdaptiveEnergyVad, type VadSegmentOutput } from './liveVad';

import {
  MicrophoneCaptureError,
  checkLiveAudioEnvironment,
  classifyMicrophoneError,
  detectDocumentMicPolicy,
  detectEmbeddedFrame,
  inspectLiveMicrophonePermissions,
  queryMicrophonePermissionState,
} from './micPermissionDiagnostics';

export {
  MicrophoneCaptureError,
  checkLiveAudioEnvironment,
  classifyMicrophoneError,
  detectDocumentMicPolicy,
  detectEmbeddedFrame,
  inspectLiveMicrophonePermissions,
  queryMicrophonePermissionState,
};

export interface LiveAudioCaptureCallbacks {
  onSegment: (segment: VadSegmentOutput) => void;
  onRmsLevel: (rms: number) => void;
  onUnexpectedStop: (reason: string) => void;
  onDeviceNotice?: (notice: string) => void;
}

export class LiveAudioCaptureSession {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentGain: GainNode | null = null;
  private deviceChangeHandler: (() => void) | null = null;

  private resampler: PolyphaseFirResampler | null = null;
  private readonly vad = new AdaptiveEnergyVad();
  private callbacks: LiveAudioCaptureCallbacks | null = null;
  private intakePaused: boolean = false;
  private active: boolean = false;

  public async acquireMicrophone(): Promise<void> {
    const envCheck = checkLiveAudioEnvironment();
    if (!envCheck.supported) {
      throw new MicrophoneCaptureError(
        envCheck.blockingCause ?? 'unsupported',
        envCheck.reason ?? 'Entorno no compatible con captura de micrófono.'
      );
    }

    if (this.stream) {
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      const permissionState = await queryMicrophonePermissionState();
      const classified = classifyMicrophoneError(err, {
        inIframe: envCheck.inIframe,
        policyAllowsMic: detectDocumentMicPolicy(),
        permissionState,
      });
      throw new MicrophoneCaptureError(classified.cause, classified.message);
    }
  }

  public async startStreaming(callbacks: LiveAudioCaptureCallbacks): Promise<{
    nativeSampleRate: number;
  }> {
    if (!this.stream) {
      await this.acquireMicrophone();
    }
    const stream = this.stream;
    if (!stream) {
      throw new Error('No se pudo inicializar el flujo de micrófono.');
    }

    this.callbacks = callbacks;
    this.intakePaused = false;
    this.vad.reset();

    const audioContext = new AudioContext();
    this.audioContext = audioContext;

    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    const nativeSampleRate = audioContext.sampleRate;
    this.resampler = new PolyphaseFirResampler(nativeSampleRate, TARGET_SAMPLE_RATE);

    try {
      await audioContext.audioWorklet.addModule(captureWorkletUrl);
    } catch (err) {
      await this.releaseAllImmediate();
      const detail = err instanceof Error ? err.message : 'módulo AudioWorklet inválido';
      throw new Error(`No se pudo iniciar el procesador de audio AudioWorklet (${detail}).`);
    }

    const sourceNode = audioContext.createMediaStreamSource(stream);
    const workletNode = new AudioWorkletNode(audioContext, 'escriba-live-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCountMode: 'explicit',
    });
    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;

    this.sourceNode = sourceNode;
    this.workletNode = workletNode;
    this.silentGain = silentGain;
    this.active = true;

    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (!this.active) return;
        this.active = false;
        void this.releaseAllImmediate();
        this.callbacks?.onUnexpectedStop(
          'El micrófono se desconectó o perdió el permiso durante la escucha (posible llamada o cambio de auricular).'
        );
      };
      track.onmute = () => {
        if (!this.active) return;
        this.callbacks?.onDeviceNotice?.(
          'El sistema silenció temporalmente el micrófono (llamada entrante o app en segundo plano). Los fragmentos previos siguen guardados.'
        );
      };
      track.onunmute = () => {
        if (!this.active) return;
        this.callbacks?.onDeviceNotice?.('');
      };
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      this.deviceChangeHandler = () => {
        if (!this.active) return;
        const tracks = stream.getAudioTracks();
        const stillLive = tracks.some((t) => t.readyState === 'live');
        if (!stillLive) {
          this.active = false;
          void this.releaseAllImmediate();
          this.callbacks?.onUnexpectedStop(
            'El dispositivo de audio cambió (p. ej. auriculares Bluetooth desconectados). Pulsa «Iniciar escucha» para continuar.'
          );
        } else {
          this.callbacks?.onDeviceNotice?.(
            'Se detectó un cambio en los dispositivos de audio (auriculares o Bluetooth). Si no ves señal en el medidor, detén y vuelve a iniciar la escucha.'
          );
        }
      };
      navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeHandler);
    }

    workletNode.port.onmessage = (event: MessageEvent<{ type?: string; samples?: Float32Array }>) => {
      if (!this.active || event.data?.type !== 'audio' || !event.data.samples) {
        return;
      }

      if (this.intakePaused || !this.resampler) {
        this.callbacks?.onRmsLevel(0);
        return;
      }

      const resampled = this.resampler.process(event.data.samples);
      if (resampled.length === 0) {
        return;
      }

      const validation = validateResampledPcm16k(resampled, TARGET_SAMPLE_RATE);
      if (!validation.valid) {
        return;
      }

      this.callbacks?.onRmsLevel(validation.rms);

      const segments = this.vad.pushSamples(resampled, Date.now());
      for (const segment of segments) {
        this.callbacks?.onSegment(segment);
      }
    };

    sourceNode.connect(workletNode);
    workletNode.connect(silentGain);
    silentGain.connect(audioContext.destination);

    return { nativeSampleRate };
  }

  public setIntakePaused(paused: boolean): void {
    if (this.intakePaused === paused) return;
    this.intakePaused = paused;
    if (paused) {
      // Discard incomplete VAD tail so a pre-saturation fragment isn't glued to a future phrase
      this.vad.reset();
      this.resampler?.reset();
    }
  }

  public async stopAndFlush(): Promise<VadSegmentOutput[]> {
    this.active = false;

    try {
      this.workletNode?.port.postMessage({ type: 'stop' });
    } catch {
      // Ignore if port already closed
    }

    this.stopMediaTracks();

    const trailingSegments: VadSegmentOutput[] = [];
    if (!this.intakePaused) {
      if (this.resampler) {
        const flushedSamples = this.resampler.flush();
        if (flushedSamples.length > 0) {
          const validation = validateResampledPcm16k(flushedSamples, TARGET_SAMPLE_RATE);
          if (validation.valid) {
            trailingSegments.push(...this.vad.pushSamples(flushedSamples, Date.now()));
          }
        }
      }

      const partial = this.vad.flushPartial(Date.now());
      if (partial) {
        trailingSegments.push(partial);
      }
    }

    await this.teardownAudioGraph();
    this.vad.reset();
    this.resampler = null;
    this.callbacks = null;

    return trailingSegments;
  }

  public async releaseAllImmediate(): Promise<void> {
    this.active = false;
    try {
      this.workletNode?.port.postMessage({ type: 'stop' });
    } catch {
      // Ignore
    }
    this.stopMediaTracks();
    await this.teardownAudioGraph();
    this.vad.reset();
    this.resampler = null;
    this.callbacks = null;
  }

  private stopMediaTracks(): void {
    if (
      this.deviceChangeHandler &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.removeEventListener
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      this.deviceChangeHandler = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.onmute = null;
        track.onunmute = null;
        track.stop();
      }
      this.stream = null;
    }
  }

  private async teardownAudioGraph(): Promise<void> {
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore
      }
      this.workletNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }

    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // Ignore
      }
      this.silentGain = null;
    }

    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      if (ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch {
          // Ignore close errors
        }
      }
    }
  }
}
