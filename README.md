# Naobi 0.2 — local preview

A desktop storage analyzer for macOS and Windows. Rust handles disk access, scanning, validation and Trash operations. Tao and Wry host the embedded user interface. No network service, account, telemetry or external font server is required. Manrope license terms are in ui/Manrope-LICENSE.

## Using Naobi

1. Start in Downloads or choose a folder. The cache shortcut inspects the macOS user cache or Windows temporary folder for old temporary files only.
2. Scan once. The space analyzer summarizes logical sizes by file type and first-level folder. Review files by category, sort by name, age or size, or filter by path. Open the containing folder to inspect an item.
3. Select individual items or the currently displayed rows. Selections persist across categories, including when hidden by filters. Review every path in the confirmation sheet. Cancel to keep all files.
4. Restore moved items in Finder or Recycle Bin. Free space usually does not increase until the system Trash is emptied separately.

The overview displays disk usage and CPU and memory samples. Choose English, Russian, German, French, Spanish, Italian, Portuguese, Polish, Japanese or Simplified Chinese. The theme and language are saved locally.

## Detection and limits

* Temporary files and incomplete downloads with a matching extension and modification age of at least 30 days.
* Installer packages and disk images (DMG, PKG, MSI, MSIX, ISO) at least 7 days old.
* Large files from 100 MB, or files from 1 MB last modified at least 180 days ago. Age and size do not imply that an item is disposable.
* In a normal folder scan, equal-sized files are compared using BLAKE3. One path per duplicate group is retained outside every category. The other paths are listed as duplicates only. File metadata may differ.
* Folder scans outside known personal directories are read-only. The dedicated cache shortcut permits review and Trash for the narrow temporary-file rules. Hidden names, links and some application directories are skipped. The scan stays on one filesystem, up to 32 levels, 150,000 entries and 2,000 candidates. Skipped counts cover encountered read errors, not intentional exclusions. Logical bytes can differ from actual physical disk usage.
* Naobi verifies selected files and retained copies again before each move. It cannot eliminate races with other writers. Avoid active applications, cloud sync, untrusted folders and backups. Finder may request automation permission on macOS. The app never empties Trash.
* Formatting opens Disk Utility or Disk Management without passing a drive or an erase command. Always back up first and verify the external volume and format in the OS.

## Build

Use stable Rust and platform build tools. Run `cargo test --locked` and `cargo run --locked`.

* macOS with Xcode Command Line Tools — `bash scripts/mac.sh` creates dist/Naobi.app with an ad hoc signature. No notarization.
* Windows with MSVC Build Tools and WebView2 Runtime — `cargo build --locked --release` creates target/release/naobi.exe. GNU LLVM builds also require the matching WebView2Loader.dll next to the executable.
