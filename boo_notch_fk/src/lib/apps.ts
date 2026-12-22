export type NotchApp = {
  name: string;
  price: string;
  inNotch: string;
  noNotch: string;
  needs: string;
  open: boolean;
  blurb: string;
  goodFor: string;
  skipIf: string;
  href: string;
  host: string;
};

export const APPS: NotchApp[] = [
  {
    name: "Boo Notch",
    price: "Free, open source (MIT)",
    inNotch: "focus timer, tasks, daily note, next meeting, music player (Spotify and Apple Music) with lyrics, AI usage meters, Apple Reminders (synced via iCloud), a pixel companion",
    noNotch: "yes, a pill at the top edge",
    needs: "macOS 14+ on Apple silicon, or Windows 10/11",
    open: true,
    blurb: "A focus companion in the notch. Timer, tasks, calendar and meetings, plus Claude, Codex and Cursor usage meters.",
    goodFor: "a free, readable-source planner that also tracks your AI limits",
    skipIf: "you want an iPhone app or an Intel Mac build",
    href: "https://github.com/connect-abdullah/Boo_Notch",
    host: "github.com/connect-abdullah/Boo_Notch",
  },
  {
    name: "NotchOwl",
    price: "Paid once ($12 early-bird, $39 regular)",
    inNotch: "tasks, focus timer, notes, today's calendar, iPhone sync",
    noNotch: "yes, top of the screen",
    needs: "macOS 14+, Apple silicon",
    open: false,
    blurb: "A planner in the notch with iPhone and Apple Watch sync, voice capture and calendar tools.",
    goodFor: "a full task planner that syncs to iPhone and Apple Watch",
    skipIf: "you want source code you can read, or you are on an Intel Mac",
    href: "https://www.notchowl.com",
    host: "notchowl.com",
  },
  {
    name: "NotchNook",
    price: "$19 once or $3/month, short trial",
    inNotch: "music, calendar, notes, to-dos, timers, a file tray",
    noNotch: "yes",
    needs: "macOS 14.6+",
    open: false,
    blurb: "The best-known one. Music, calendar, notes, to-dos, timers and a file tray in one panel.",
    goodFor: "one notch that does a bit of everything",
    skipIf: "you want something quiet, or you do not want a subscription option",
    href: "https://lo.cafe/notchnook",
    host: "lo.cafe/notchnook",
  },
  {
    name: "Boring Notch",
    price: "Free, open source",
    inNotch: "music with a visualizer, calendar, file shelf with AirDrop, volume and brightness pop-ups",
    noNotch: "not stated",
    needs: "macOS 14+",
    open: true,
    blurb: "Free and open source. Music controls, a calendar, a file shelf and new volume and brightness pop-ups.",
    goodFor: "music and files without paying",
    skipIf: "you want tasks or a focus timer",
    href: "https://boringnotch.com",
    host: "boringnotch.com",
  },
  {
    name: "Alcove",
    price: "Paid once, short trial",
    inNotch: "music controls and polished Dynamic Island style animations",
    noNotch: "not stated",
    needs: "macOS 15+",
    open: false,
    blurb: "A Dynamic Island for the Mac, known for its animation. One license covers up to 3 Macs.",
    goodFor: "a notch that looks and moves beautifully",
    skipIf: "you are on macOS 14 or older",
    href: "https://tryalcove.com",
    host: "tryalcove.com",
  },
  {
    name: "MediaMate",
    price: "From €6.99, try mode",
    inNotch: "what's playing, new volume and brightness pop-ups",
    noNotch: "not stated",
    needs: "macOS 13+",
    open: false,
    blurb: "Swaps the old volume and brightness pop-ups for small modern ones and shows what is playing.",
    goodFor: "a light touch, nothing else",
    skipIf: "you want the notch to hold tasks or files",
    href: "",
    host: "",
  },
];

export const PICKS: [string, string][] = [
  ["Free, with tasks and a focus timer", "Boo Notch"],
  ["Music, files, free", "Boring Notch"],
  ["The most in one panel", "NotchNook"],
  ["A polished island", "Alcove"],
  ["Nicer volume and brightness", "MediaMate"],
  ["Tasks that sync to iPhone", "NotchOwl"],
];
