# Luma

An early desktop disk cleaner for macOS and Windows. Rust handles file access and drives. Tao and Wry host an offline HTML/CSS/JavaScript interface with bundled Manrope fonts.

## Features

* View mounted volumes, file systems, available space and usage.
* Review nonempty .tmp, .log, .part, .crdownload and .cache files older than 30 days. Extensions are case sensitive. A suggestion does not mean the file is safe to discard.
* Find duplicate content by size and BLAKE3. The lexicographically first path in each group stays outside the selection. Review it before moving copies, especially in synced folders.
* Switch between English, Russian, German, French, Spanish, Italian, Portuguese, Polish, Japanese and Simplified Chinese.

## Safety and limits

Start in Downloads or choose a folder under Downloads, Documents, Desktop, Pictures, Videos or Music. Review the paths and select files individually. Luma rechecks the content of selected files and retained copies before asking the OS to move each file to Trash. If a move fails the count may be lower than the selection. Use Finder or Recycle Bin to restore items. Disk space usually stays occupied until Trash is emptied separately.

No elevated cleaner, permanent delete command, automatic cleaning, analytics or remote UI. Avoid folders with concurrent changes, untrusted writers, backups or cloud sync. Path checks cannot eliminate races during filesystem changes. Identical contents can have distinct metadata. A separate backup is recommended.

The scanner skips symbolic links, hidden names and some application directories. It stays on one filesystem and searches up to 32 levels, 150,000 entries and 2,000 suggestions. The skipped counter covers encountered read errors, not filtered entries. On macOS Finder automation permission may be requested when moving files.

Formatting is delegated to Disk Utility or Disk Management. Luma only launches the system tool. No device or erase command is passed. Back up data and verify the external volume, capacity and format in the OS before proceeding. Available formats depend on the OS and device.

## Build

Install stable Rust and the platform build tools. Run `cargo test --locked` and `cargo run --locked`.

* macOS with Xcode Command Line Tools — `bash scripts/mac.sh` creates dist/Luma.app with a local ad hoc signature. No notarization.
* Windows with MSVC Build Tools and WebView2 Runtime — `cargo build --locked --release` creates target/release/luma.exe.

GitHub Actions produces unsigned Windows and ad hoc signed macOS builds. This is a preview, not a production release. Manrope font terms are in ui/Manrope-LICENSE.
