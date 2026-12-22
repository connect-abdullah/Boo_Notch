import { execFile } from 'node:child_process';

/**
 * Lid-closed Keep Awake, the Windows counterpart of the Mac build's `pmset disablesleep`.
 * Windows decides what closing the lid does from the power plan's LIDACTION setting (0 do nothing,
 * 1 sleep, 2 hibernate, 3 shut down). While Keep Awake holds the lid, BOO sets it to "do nothing" on
 * the active plan, for mains and battery, and puts the user's values back afterwards. The values are
 * saved first, so a crash is undone at the next launch. Changing the current user's plan needs no admin.
 */
const SUB = 'SUB_BUTTONS', LID = 'LIDACTION';

function powercfg(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('powercfg.exe', args, { windowsHide: true, timeout: 8000 }, (err, out) => (err ? reject(err) : resolve(String(out))));
  });
}

/** The plan's current lid actions, or null when this PC has no lid setting (a desktop). */
export async function readLid(): Promise<{ ac: number; dc: number } | null> {
  try {
    const out = await powercfg(['/query', 'SCHEME_CURRENT', SUB, LID]);
    const ac = out.match(/Current AC Power Setting Index:\s*0x([0-9a-f]+)/i);
    const dc = out.match(/Current DC Power Setting Index:\s*0x([0-9a-f]+)/i);
    if (!ac || !dc) return null;
    return { ac: parseInt(ac[1], 16), dc: parseInt(dc[1], 16) };
  } catch {
    return null;
  }
}

export async function writeLid(v: { ac: number; dc: number }): Promise<boolean> {
  try {
    await powercfg(['/setacvalueindex', 'SCHEME_CURRENT', SUB, LID, String(v.ac)]);
    await powercfg(['/setdcvalueindex', 'SCHEME_CURRENT', SUB, LID, String(v.dc)]);
    await powercfg(['/setactive', 'SCHEME_CURRENT']);
    return true;
  } catch {
    return false;
  }
}
