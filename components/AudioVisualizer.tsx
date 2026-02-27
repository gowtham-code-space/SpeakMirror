import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  stream: MediaStream | null;
  isRecording: boolean;
}

const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ stream, isRecording }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  // Cleanup helper
  const cleanup = () => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    analyserRef.current = null;
  };

  // Resize canvas to match display size (fixes blurry canvas bug)
  const resizeCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height } = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.scale(dpr, dpr);
    }
  };

  useEffect(() => {
    if (!stream || !canvasRef.current || !isRecording) {
      // Draw idle flat line when not recording
      const canvas = canvasRef.current;
      if (canvas) {
        resizeCanvas();
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const w = canvas.width / dpr;
          const h = canvas.height / dpr;
          ctx.clearRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(99,102,241,0.3)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.stroke();
        }
      }
      return;
    }

    resizeCanvas();

    // Bug fix: always create a fresh AudioContext
    cleanup();

    try {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch (e) {
      console.error('AudioContext failed:', e);
      return;
    }

    const audioContext = audioContextRef.current;
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512; // Higher resolution
    analyser.smoothingTimeConstant = 0.8; // Smooth transitions
    analyserRef.current = analyser;

    try {
      sourceRef.current = audioContext.createMediaStreamSource(stream);
      sourceRef.current.connect(analyser);
      // Intentionally NOT connecting to destination to prevent feedback
    } catch (e) {
      console.error('Failed to connect audio source:', e);
      return;
    }

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const canvas = canvasRef.current;
    const dpr = window.devicePixelRatio || 1;

    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width / dpr;
      const H = canvas.height / dpr;

      animationRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);

      // Clear with slight fade for motion blur effect
      ctx.clearRect(0, 0, W, H);

      const totalBars = 60; // Fixed number of bars regardless of buffer
      const step = Math.floor(bufferLength / totalBars);
      const gap = 3;
      const barWidth = (W - gap * (totalBars - 1)) / totalBars;

      for (let i = 0; i < totalBars; i++) {
        // Average a chunk of frequencies per bar
        let sum = 0;
        for (let j = 0; j < step; j++) {
          sum += dataArray[i * step + j] || 0;
        }
        const avg = sum / step;

        const barHeight = Math.max(3, (avg / 255) * (H - 8));
        const x = i * (barWidth + gap);
        const y = H - barHeight;

        // Gradient: indigo → violet → purple based on height
        const intensity = avg / 255;
        const r = Math.round(99 + intensity * 156);   // 99 → 255
        const g = Math.round(102 - intensity * 52);   // 102 → 50
        const b = Math.round(241 - intensity * 91);   // 241 → 150

        // Bar gradient (bottom brighter, top slightly faded)
        const gradient = ctx.createLinearGradient(x, y, x, H);
        gradient.addColorStop(0, `rgba(${r},${g},${b},0.9)`);
        gradient.addColorStop(1, `rgba(${r},${g},${b},0.4)`);

        ctx.fillStyle = gradient;

        // Rounded top corners
        const radius = Math.min(barWidth / 2, 4);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + barWidth - radius, y);
        ctx.quadraticCurveTo(x + barWidth, y, x + barWidth, y + radius);
        ctx.lineTo(x + barWidth, H);
        ctx.lineTo(x, H);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
        ctx.fill();

        // Glow effect for taller bars
        if (intensity > 0.5) {
          ctx.shadowColor = `rgba(${r},${g},${b},0.6)`;
          ctx.shadowBlur = 8;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
    };

    draw();

    // Handle canvas resize
    const resizeObserver = new ResizeObserver(() => {
      resizeCanvas();
    });
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      cleanup();
    };
  }, [stream, isRecording]);

  return (
    <div className="relative w-full">
      {/* Subtle label */}
      {isRecording && (
        <div className="absolute top-2 right-3 flex items-center gap-1.5 z-10">
          <div className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
          <span className="text-[10px] font-semibold text-white/60 uppercase tracking-widest">Live</span>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="w-full h-20 rounded-xl"
        style={{ background: 'rgba(15, 15, 30, 0.6)', backdropFilter: 'blur(8px)' }}
      />
    </div>
  );
};

export default AudioVisualizer;