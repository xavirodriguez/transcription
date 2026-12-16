import WhisperWorker from '../workers/whisper.worker?worker';

export type WhisperOwner = 'stt' | 'live' | 'diagnose';

class SharedWhisperWorkerHost {
  private worker: Worker | null = null;
  private activeOwner: WhisperOwner | null = null;
  private activeToken: string | null = null;

  public getActiveOwner(): WhisperOwner | null {
    return this.activeOwner;
  }

  public isBusyFor(requester: WhisperOwner): boolean {
    return this.activeOwner !== null && this.activeOwner !== requester;
  }

  public getWorker(): Worker {
    if (!this.worker) {
      this.worker = new WhisperWorker();
    }
    return this.worker;
  }

  public acquire(owner: WhisperOwner, token: string): Worker {
    if (this.activeOwner !== null && this.activeOwner !== owner) {
      const ownerLabel =
        this.activeOwner === 'stt'
          ? 'transcripción de archivo'
          : this.activeOwner === 'live'
            ? 'traducción en directo'
            : 'autodiagnóstico del motor';
      throw new Error(
        `El motor Whisper está ocupado con una ${ownerLabel} en curso. Espera o detén esa operación antes de iniciar otra.`
      );
    }
    this.activeOwner = owner;
    this.activeToken = token;
    return this.getWorker();
  }

  public release(owner: WhisperOwner, token?: string): void {
    if (this.activeOwner !== owner) return;
    if (token !== undefined && this.activeToken !== token) return;
    this.activeOwner = null;
    this.activeToken = null;
  }

  public resetWorker(owner?: WhisperOwner): void {
    if (owner && this.activeOwner !== null && this.activeOwner !== owner) {
      return;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.activeOwner = null;
    this.activeToken = null;
  }
}

export const sharedWhisperWorker = new SharedWhisperWorkerHost();
