// One coordinate system for the whole video: 1920x1080 stage pixels at zoom 1.
// Every control is laid out from these rects, and the cursor aims at the centre of the same rect,
// so what is clicked and what is drawn can never drift apart.
export type Rect = { x: number; y: number; w: number; h: number };
export const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
export const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const inside = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export const W = 1920;
export const H = 1080;
export const NOTCH = R(W / 2 - 130, 0, 260, 34);

export const PANEL = R(370, 0, 1180, 580);
export const BODY = R(PANEL.x + 24, 84, 1132, 392);

const GAP = 14;
const COL_W = (BODY.w - GAP * 3) / 4;
export const col = (i: number): Rect => R(BODY.x + i * (COL_W + GAP), BODY.y, COL_W, BODY.h);

// Header icons, right aligned, 26px wide with 26px gaps.
const iconRect = (fromRight: number): Rect => R(PANEL.x + PANEL.w - 24 - 26 - fromRight * 52, 29, 26, 26);
export const ICON = { close: iconRect(0), gear: iconRect(1), speaker: iconRect(2), pass: iconRect(3), cup: iconRect(4), claude: iconRect(5), music: iconRect(6), files: iconRect(7), chart: iconRect(8) };
export type Tab = "" | "chart" | "files" | "music" | "claude" | "cup";

// Workspace
export const TASKS = col(0);
export const FOCUS = R(col(1).x, BODY.y, COL_W, 232);
export const REMINDERS = R(col(1).x, BODY.y + 244, COL_W, 148);
export const NOTEPAD = col(2);
export const CAL = col(3);
export const taskRow = (i: number): Rect => R(TASKS.x + 14, TASKS.y + 58 + i * 58, TASKS.w - 28, 46);
export const taskCheck = (i: number): Rect => R(taskRow(i).x + 12, taskRow(i).y + 12, 22, 22);
export const START = R(FOCUS.x + (FOCUS.w - 150) / 2, FOCUS.y + 168, 150, 42);

// Meeting blob
export const BLOB = R(W / 2 - 200, 0, 400, 176);
export const JOIN = R(BLOB.x + 122, 118, 150, 38);

// Meet window
export const MEET = R(560, 270, 800, 480);
export const MEET_CLOSE = R(MEET.x + 16, MEET.y + 14, 14, 14);

// Insights / Keep Awake
export const SIDE = R(BODY.x, BODY.y, 300, BODY.h);
export const MAIN = R(BODY.x + 310, BODY.y, BODY.w - 310, BODY.h);
export const PRESET_W = 76;
export const preset = (i: number): Rect => R(MAIN.x + 16 + i * (PRESET_W + 8), MAIN.y + 52, PRESET_W, 34);
export const KA_BUTTON = R(SIDE.x + 14, SIDE.y + SIDE.h - 14 - 40, SIDE.w - 28, 40);
