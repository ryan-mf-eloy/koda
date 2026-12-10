/** A 16:9 slide with a title and bullets, and the next slides as a filmstrip. */
export function SlidesThumb() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-[6%] p-[10%]">
      <div className="flex aspect-video w-full flex-col justify-center gap-[8%] rounded-[4%] border border-line bg-raised px-[10%] shadow-sm">
        <div className="h-[11%] w-3/5 rounded-full bg-warning" />
        {[0.8, 0.65, 0.7].map((width, i) => (
          <div key={i} className="flex h-[6%] items-center gap-[4%]">
            <span className="aspect-square h-full rounded-full bg-fg-muted" />
            <span
              className="h-full rounded-full bg-fg-faint"
              style={{ width: `${width * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="grid w-full grid-cols-4 gap-[4%]">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aspect-video rounded-[8%] border border-line bg-raised" />
        ))}
      </div>
    </div>
  );
}
