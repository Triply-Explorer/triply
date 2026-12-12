interface GlobeMessageProps {
  title: string
  children: string
}

/** Centered message shown inside the globe area: loading, unavailable or error states. */
function GlobeMessage({ title, children }: GlobeMessageProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <p className="font-semibold text-stone-50">{title}</p>
      <p className="max-w-xs text-sm text-stone-300">{children}</p>
    </div>
  )
}

export default GlobeMessage
