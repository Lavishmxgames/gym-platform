import type { ReactNode } from "react";

/**
 * The arrangement of the Today tab (ADR 0014, proposal E). One column on a phone. From 768 px two columns: the workout on
 * top, the to do and the week side by side, the key data under them. From 1180 px twelve columns: the workout on the left
 * (7), the to do above the week on the right (5), the key data in a row below. The DOM order is the reading order (workout,
 * to do, week, key data) and it is also the visual order in every size: the grid only places the blocks, it never reorders them. The gaps are the rhythm of `Page`.
 * It draws no data: the page passes the four blocks.
 */
export const gridClass = "grid grid-cols-1 items-start gap-7 sm:gap-8 md:grid-cols-2 lg:gap-10 wide:grid-cols-12 wide:gap-x-8";
export const areaClass = {
  today: "min-w-0 md:col-span-2 md:row-start-1 wide:col-span-7 wide:row-span-2",
  todo: "min-w-0 md:col-start-1 md:row-start-2 wide:col-span-5 wide:col-start-8 wide:row-start-1",
  week: "min-w-0 md:col-start-2 md:row-start-2 wide:col-span-5 wide:col-start-8 wide:row-start-2",
  key: "min-w-0 md:col-span-2 md:row-start-3 wide:col-span-12",
} as const;

export function TodayGrid({ today, todo, week, keyData }: { today: ReactNode; todo: ReactNode; week: ReactNode; keyData: ReactNode }) {
  return (
    <div data-layout="today-grid" className={gridClass}>
      <div data-area="today" className={areaClass.today}>
        {today}
      </div>
      <div data-area="todo" className={areaClass.todo}>
        {todo}
      </div>
      <div data-area="week" className={areaClass.week}>
        {week}
      </div>
      <div data-area="key" className={areaClass.key}>
        {keyData}
      </div>
    </div>
  );
}
