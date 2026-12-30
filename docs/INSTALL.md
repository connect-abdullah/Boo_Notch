# Installing Boo Notch

Boo Notch is a free, open-source app. This page explains how to install it, and why macOS or Windows shows a warning the first time you open it.

## Windows

1. Download **BOO-Setup-1.0.6.exe** from the [latest release](https://github.com/connect-abdullah/Boo_Notch/releases/latest). You need Windows 10 (version 2004 or later) or Windows 11, 64-bit. **BOO-Portable-1.0.6.exe** runs without installing.
2. Open it. The installer is not code-signed yet, so SmartScreen may show "Windows protected your PC". Click **More info**, then **Run anyway**.
3. Follow the installer. BOO appears in a pill at the top of your screen.

To update, click **Update** in the panel when it appears, or open **Settings → Support / About** and click **Update now**. To remove BOO, use **Settings → Apps → Installed apps** in Windows.

The rest of this page is for the Mac.

## Why macOS shows a warning

I don't have an Apple Developer account yet. An Apple Developer account costs a yearly fee, and it is what lets an app get a **Developer ID** signature and **notarization** from Apple. Without them, macOS cannot verify who built the app, so it shows a warning when you open it for the first time.

Boo Notch is **ad-hoc signed**. That means every build carries a signature that proves the file has not been changed since it was built here, but it does not identify a registered developer. The app is safe to run as far as the code goes. You can read all of it in this repository and build it yourself (see the [README](../README.md#set-up-locally)).

You may see one of these messages:

- "**BOO** can't be opened because Apple cannot check it for malicious software."
- "**BOO** can't be opened because the developer cannot be verified."
- "**BOO** is damaged and can't be opened. You should move it to the Trash."

The third one is misleading. The app is not damaged. It is the quarantine flag that macOS adds to files downloaded from the internet. Use the steps below to get past it.

## Before you start

1. Download **BOO.dmg** from the [latest release](https://github.com/connect-abdullah/Boo_Notch/releases/latest).
2. Optional, but recommended: check the download. Open Terminal and run the command below. The result must match the value in [BOO.dmg.sha256](https://github.com/connect-abdullah/Boo_Notch/releases/latest/download/BOO.dmg.sha256).

   ```bash
   shasum -a 256 ~/Downloads/BOO.dmg
   ```

3. Confirm your Mac meets the requirements: **Apple Silicon (M-series)** and **macOS 14 (Sonoma) or later**.

## Install

1. Open **BOO.dmg**.
2. Drag **BOO** into **Applications**.
3. Eject the disk image.

## Open BOO for the first time

### Option A: System Settings (recommended)

1. Open **Applications** and double-click **BOO**. macOS shows the warning. Click **Done** (not Move to Trash).
2. Open **System Settings → Privacy & Security**.
3. Scroll down to the **Security** section. You will see a message saying "BOO was blocked…".
4. Click **Open Anyway** and confirm with your Mac password or Touch ID.
5. In the next dialog, click **Open**.

macOS only shows **Open Anyway** for about an hour after the blocked attempt. If the button is gone, double-click BOO again to make the message reappear, then repeat the steps above.

> On macOS 15 (Sequoia) and later, Control-click → **Open** no longer bypasses this warning. Use Option A.

### Option B: Terminal (one command)

Use this only if Option A does not work. It removes the quarantine flag that macOS added when you downloaded the app.

```bash
xattr -dr com.apple.quarantine /Applications/BOO.app
```

Then open BOO normally. Only run this for a file you downloaded from the project's official page, and only after checking the checksum above.

## Update

Boo Notch can update itself: open **Settings → Support / About** and click **Update now**. Boo Notch downloads the new version from GitHub, checks it against the published checksum, replaces itself and reopens. Your tasks, notes and settings are kept.

If you don't see **Updates** on that page, your copy is from before this was added. Download the new **BOO.dmg** once and drag **BOO** into **Applications**, replacing the old copy.

## Permissions after an update

Boo Notch asks for Calendar, Reminders, Notifications and Accessibility only when a feature needs them. Because the app is ad-hoc signed, macOS can treat a new version as a new app. If a permission stops working after you update, open **System Settings → Privacy & Security**, remove BOO from that permission's list, and let Boo Notch ask again.

## Uninstall

Drag **BOO** from Applications to the Trash. Your local data (tasks, notes, focus history) is stored on your Mac and can be exported from Settings before you remove the app.

## Getting help

If the steps above don't work, open an issue on the [GitHub repository](https://github.com/connect-abdullah/Boo_Notch/issues) and include your macOS version and the exact message you see.
