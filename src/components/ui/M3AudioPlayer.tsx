import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Pause, Play } from 'lucide-react';
import { M3IconButton } from './m3';

interface M3AudioPlayerProps {
  src: string;
  /** Referencia al elemento <audio> para permitir búsquedas externas. */
  audioRef?: RefObject<HTMLAudioElement | null>;
  onTimeUpdate?: () => void;
  onEnded?: () => void;
  label?: string;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function M3AudioPlayer({
  src,
  audioRef,
  onTimeUpdate,
  onEnded,
  label = 'Grabación',
}: M3AudioPlayerProps) {
  const innerRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [src]);

  const assignRef = (node: HTMLAudioElement | null) => {
    innerRef.current = node;
    if (audioRef) {
      (audioRef as { current: HTMLAudioElement | null }).current = node;
    }
  };

  const togglePlayback = () => {
    const el = innerRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleSeek = (value: number) => {
    const el = innerRef.current;
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  };

  const progressPercent = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
  const sliderStyle = { '--m3-slider-fill': `${progressPercent}%` } as CSSProperties;

  return (
    <div className="flex items-center gap-3">
      <audio
        ref={assignRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onDurationChange={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
          onTimeUpdate?.();
        }}
        onEnded={() => {
          setIsPlaying(false);
          onEnded?.();
        }}
      />
      <M3IconButton
        icon={isPlaying ? Pause : Play}
        label={isPlaying ? `Pausar ${label}` : `Reproducir ${label}`}
        variant="filled"
        size="lg"
        onClick={togglePlayback}
      />
      <div className="min-w-0 flex-1">
        <input
          type="range"
          aria-label={`Posición de ${label}`}
          aria-valuetext={`${formatClock(currentTime)} de ${formatClock(duration)}`}
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.05}
          value={Math.min(currentTime, duration > 0 ? duration : 1)}
          disabled={duration <= 0}
          onChange={(event) => handleSeek(Number(event.target.value))}
          style={sliderStyle}
          className="m3-slider"
        />
        <div className="-mt-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-md-on-surface-variant">
          <span>{formatClock(currentTime)}</span>
          <span>{formatClock(duration)}</span>
        </div>
      </div>
    </div>
  );
}
