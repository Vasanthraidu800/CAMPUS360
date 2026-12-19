import { useEffect, useRef, useState } from "react";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/—·";

interface DecryptedTextProps {
  text: string;
  className?: string;
  delay?: number;
}

/**
 * DecryptedText — mono label scrambles into place on mount.
 * Short labels only; runs once, respects reduced motion.
 */
export function DecryptedText({ text, className = "", delay = 0 }: DecryptedTextProps) {
  const [display, setDisplay] = useState(text);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(text);
      return;
    }
    let frame = 0;
    let interval = 0;
    const totalFrames = Math.max(8, text.length);
    const timeout = window.setTimeout(() => {
      interval = window.setInterval(() => {
        frame += 1;
        const settled = Math.floor((frame / totalFrames) * text.length);
        let out = text.slice(0, settled);
        for (let i = settled; i < text.length; i += 1) {
          out +=
            text[i] === " "
              ? " "
              : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        }
        setDisplay(out);
        if (frame >= totalFrames) {
          window.clearInterval(interval);
          setDisplay(text);
        }
      }, 24);
    }, delay);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, [text, delay]);

  return (
    <span className={className} aria-label={text}>
      <span aria-hidden="true">{display}</span>
    </span>
  );
}
