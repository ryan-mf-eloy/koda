/** A web page: browser bar with an address, a hero with a heading and a button, two cards. */
export function PageThumb() {
  return (
    <div className="flex h-full items-end justify-center px-[10%] pt-[10%]">
      <div className="flex h-full w-full flex-col overflow-hidden rounded-t-[6%] border border-b-0 border-line bg-raised shadow-sm">
        <div className="flex h-[14%] shrink-0 items-center gap-[3%] border-b border-line bg-inset px-[5%]">
          {[0, 1, 2].map((i) => (
            <span key={i} className="aspect-square h-[30%] rounded-full bg-fg-faint" />
          ))}
          <span className="ml-[4%] h-[40%] flex-1 rounded-full bg-surface" />
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-[7%] p-[8%]">
          <span className="h-[9%] w-3/5 rounded-full bg-fg-secondary" />
          <span className="h-[6%] w-2/5 rounded-full bg-fg-faint" />
          <span className="h-[12%] w-1/4 rounded-full bg-info" />
          <div className="mt-[4%] grid h-[30%] w-full grid-cols-2 gap-[6%]">
            <span className="rounded-[8%] bg-inset" />
            <span className="rounded-[8%] bg-inset" />
          </div>
        </div>
      </div>
    </div>
  );
}
