# Naobi

**Find what fills your disk. Check what stays before moving anything to Trash.**

[macOS · Apple Silicon](https://github.com/lersedev/Naobi/releases/download/v0.5.0/Naobi-0.5-macOS-arm64.dmg) · [Windows · x64](https://github.com/lersedev/Naobi/releases/download/v0.5.0/Naobi-0.5-Windows-x64.zip) · [Release notes and checksums](https://github.com/lersedev/Naobi/releases/tag/v0.5.0) · [Инструкция на русском](README.ru.md)

![Storage overview in dark mode](docs/screens/home-en.png)

## Install 0.5.0

1. Download the installer or archive for your computer. Compare its SHA-256 hash with the release file using `shasum -a 256 Naobi-0.5-macOS-arm64.dmg` on macOS or `Get-FileHash <zip>` in PowerShell.
2. **Mac** — open the DMG and drag Naobi into Applications. Eject the disk image and launch Naobi from Applications. The DMG and app are signed with Developer ID and notarized by Apple. **Windows** — extract the ZIP contents into the same directory, then open Naobi.exe. WebView2 Runtime is required. The executable is unsigned.
3. Your OS may block an unverified build. If you cannot verify it, use the source build instructions below. Keep system protections enabled.

## How it works

A desktop storage analyzer for macOS and Windows. Rust handles disk access, scanning, validation and Trash operations. Tao and Wry host the embedded user interface. No network service, account, telemetry or external font server is required. Manrope license terms are in ui/Manrope-LICENSE.

## Using Naobi

1. Start in Downloads or choose a folder. The cache shortcut inspects the macOS user cache or Windows temporary folder for old temporary files only.
2. Add up to 12 non-overlapping folders and exclude subfolders for this session. A read-only location makes the entire selection read-only. Expand the source controls to adjust folders after a scan. Changing sources resets the scan. Cancelling a repeat scan restores the previous report. Clear checked rows first.
3. Quick analysis reads metadata only. Drill into folders, filter by file type, search by path and inspect the largest files below the current folder in pages of 50. A full scan also looks for duplicates and cleanup candidates. Review files by category, sort by name, age or size, or filter by path. Open the containing folder to inspect an item.
4. Select individual items or the currently displayed rows. Selections persist across categories, including when hidden by filters. The selection bar counts items outside the current list. Review every path in the confirmation sheet. Cancel to keep all files.
5. Restore moved items in Finder or Recycle Bin. Free space usually does not increase until the system Trash is emptied separately.

JSON export saves scan statistics, folder and type totals, candidate paths and the 50 largest files across all sources. Filters do not redact this report. Save as a new .json file. Do not share reports without checking the paths.

The overview displays disk usage and CPU and memory samples. Choose English, Russian, German, French, Spanish, Italian, Portuguese, Polish, Japanese or Simplified Chinese. The theme and language are saved locally.

## Screenshots

These examples use fictional file paths and sample data. Click an image to enlarge it.

| File types and folders | Results in light mode |
| --- | --- |
| ![Folder analysis](docs/screens/map-en.png) | ![List with selection](docs/screens/all-light-en.png) |
| **Final review** | **Mounted drives** |
| ![Review retained copies](docs/screens/review-en.png) | ![Volumes](docs/screens/disks-en.png) |

## Detection and limits

* Temporary files and incomplete downloads with a matching extension and modification age of at least 30 days.
* Installer packages and disk images (DMG, PKG, MSI, MSIX, ISO) at least 7 days old.
* Defaults are 100 MB, or 1 MB when last modified at least 180 days ago. Customize the large-file size and age thresholds before the next full scan. Age and size do not imply that an item is disposable.
* In a normal folder scan, equal-sized files across all roots are compared using BLAKE3. At 1 MB or larger a first/last 4 KiB check rules out mismatches before full hashing. Use Keep this copy to change the retained path for a whole group before selecting files. One path per duplicate group is retained outside every category. The other paths are listed as duplicates only. File metadata may differ.
* Folder scans outside known personal directories are read-only. The dedicated cache shortcut permits review and Trash for the narrow temporary-file rules. Hidden names, links and some application directories are skipped. The scan stays on one filesystem, up to 32 levels, 150,000 entries and 2,000 candidates. Skipped counts cover encountered read errors, not intentional exclusions. Logical bytes can differ from actual physical disk usage.
* Naobi verifies selected files and retained copies again before each move. It cannot eliminate races with other writers. Avoid active applications, cloud sync, untrusted folders and backups. Finder may request automation permission on macOS. The app never empties Trash.
* Formatting opens Disk Utility or Disk Management without passing a drive or an erase command. Always back up first and verify the external volume and format in the OS.

## Build

Use stable Rust and platform build tools. Run `cargo test --locked`, `node tests/ui.cjs` (Node.js) and `cargo run --locked`.

* macOS with Xcode Command Line Tools — `bash scripts/mac.sh` creates dist/Naobi.app with an ad hoc signature. No notarization.
* Windows with MSVC Build Tools and WebView2 Runtime — `cargo build --locked --release` creates target/release/naobi.exe. GNU LLVM builds also require the matching WebView2Loader.dll next to the executable.
