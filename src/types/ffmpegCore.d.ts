declare module '@ffmpeg/core' {
  export interface FFmpegCoreLogEvent {
    type: string;
    message: string;
  }

  export interface FFmpegCoreProgressEvent {
    progress: number;
    time: number;
  }

  export interface FFmpegCoreFS {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
  }

  export interface FFmpegCoreModule {
    FS: FFmpegCoreFS;
    ret: number;
    exec(...args: string[]): number;
    reset(): void;
    setTimeout(timeout: number): void;
    setLogger(logger: (event: FFmpegCoreLogEvent) => void): void;
    setProgress(progress: (event: FFmpegCoreProgressEvent) => void): void;
  }

  export interface FFmpegCoreModuleOverrides {
    locateFile?: (path: string, prefix?: string) => string;
    mainScriptUrlOrBlob?: string;
  }

  export type FFmpegCoreFactory = (
    overrides?: FFmpegCoreModuleOverrides
  ) => Promise<FFmpegCoreModule>;

  const createFFmpegCore: FFmpegCoreFactory;
  export default createFFmpegCore;
}
