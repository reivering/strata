import { useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Recognition = any;

const Ctor = (): (new () => Recognition) | undefined =>
  typeof window === 'undefined' ? undefined : ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition);

/** Dictation with the browser's own speech recognition. Hidden where the browser has none. */
export function VoiceButton({ onText, className = '' }: { onText: (text: string, final: boolean) => void; className?: string }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const supported = !!Ctor();

  useEffect(() => () => rec.current?.abort?.(), []);
  if (!supported) return null;

  const toggle = () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const R = Ctor()!;
    const r = new R();
    r.lang = navigator.language || 'en-US';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      let text = '';
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      onText(text.trim(), final);
    };
    r.onerror = (e: any) => {
      setError(e.error === 'not-allowed' ? 'Microphone blocked. Allow it in the browser, or use an https address.' : 'Voice input stopped');
      setTimeout(() => setError(null), 4000);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    setError(null);
    setListening(true);
    r.start();
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title={error ?? (listening ? 'Stop listening' : 'Speak instead of typing')}
      aria-pressed={listening}
      className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
        listening ? 'bg-selected text-primary' : error ? 'text-primary' : 'text-muted hover:text-primary hover-surface'
      } ${className}`}
    >
      <Mic className={`w-4 h-4 ${listening ? 'animate-pulse' : ''}`} strokeWidth={1.5} />
    </button>
  );
}
