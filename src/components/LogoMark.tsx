/** The Strata mark: three stacked layers on the accent square. */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <div className="rounded-[6px] bg-accent flex items-center justify-center shrink-0" style={{ width: size, height: size, borderRadius: size / 4 }}>
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 16 16" fill="none">
        <path d="M2 4.5L8 2L14 4.5L8 7L2 4.5Z" fill="white" />
        <path d="M2 8L8 10.5L14 8" stroke="white" strokeOpacity="0.8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M2 11.2L8 13.7L14 11.2" stroke="white" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
