//! Thin native shell around the web app: native save/open dialogs come from the
//! dialog plugin, and these commands read and write the chosen files. Project files
//! double-clicked in Finder or Explorer arrive from the system and are handed to the page.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext};
use tauri::{Emitter, Manager};

/// Puts a graph on the system clipboard as vector PDF (what Illustrator, Keynote,
/// PowerPoint and Word paste as editable shapes on a Mac), SVG, and a PNG fallback.
#[tauri::command]
fn copy_graph(pdf: Vec<u8>, svg: String, png: Vec<u8>) -> Result<(), String> {
    let ctx = ClipboardContext::new().map_err(|e| format!("Clipboard unavailable: {e}"))?;
    ctx.set(clipboard_formats(pdf, svg, png)).map_err(|e| format!("Could not copy: {e}"))
}

#[cfg(target_os = "macos")]
fn clipboard_formats(pdf: Vec<u8>, svg: String, png: Vec<u8>) -> Vec<ClipboardContent> {
    vec![
        // NSPasteboardTypePDF; Adobe apps read this as vector artwork.
        ClipboardContent::Other("com.adobe.pdf".into(), pdf),
        ClipboardContent::Other("public.svg-image".into(), svg.into_bytes()),
        ClipboardContent::Other("public.png".into(), png),
    ]
}

#[cfg(target_os = "windows")]
fn clipboard_formats(pdf: Vec<u8>, svg: String, png: Vec<u8>) -> Vec<ClipboardContent> {
    vec![
        ClipboardContent::Other("Portable Document Format".into(), pdf),
        ClipboardContent::Other("image/svg+xml".into(), svg.clone().into_bytes()),
        ClipboardContent::Other("PNG".into(), png),
        // Illustrator also turns pasted SVG markup into vector objects.
        ClipboardContent::Text(svg),
    ]
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn clipboard_formats(pdf: Vec<u8>, svg: String, png: Vec<u8>) -> Vec<ClipboardContent> {
    vec![
        ClipboardContent::Other("application/pdf".into(), pdf),
        ClipboardContent::Other("image/svg+xml".into(), svg.clone().into_bytes()),
        ClipboardContent::Other("image/png".into(), png),
        ClipboardContent::Text(svg),
    ]
}

/// Largest project file the app will open (protects against a huge file freezing the app).
const MAX_OPEN_BYTES: u64 = 50 * 1024 * 1024;

/// Shows the native Save dialog and writes the data to the file the user chose.
/// The web page never supplies a path, so page code cannot write anywhere the user
/// did not pick. Returns the name of the saved file, or None if the user cancels.
#[tauri::command(async)]
fn save_file(app: tauri::AppHandle, name: String, ext: String, kind: String, data: Vec<u8>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let ext = clean_ext(&ext)?;
    let Some(picked) = app.dialog().file().set_file_name(clean_name(&name)).add_filter(kind, &[ext.as_str()]).blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| format!("Could not save: {e}"))?;
    fs::write(&path, data).map_err(|e| format!("Could not save {}: {e}", path.display()))?;
    Ok(Some(path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(name)))
}

/// Shows the native Open dialog and returns the chosen file's name and text.
/// Returns None if the user cancels.
#[tauri::command(async)]
fn open_text_file(app: tauri::AppHandle, exts: Vec<String>, kind: String) -> Result<Option<(String, String)>, String> {
    use tauri_plugin_dialog::DialogExt;
    let exts: Vec<String> = exts.iter().map(|e| clean_ext(e)).collect::<Result<_, _>>()?;
    let refs: Vec<&str> = exts.iter().map(String::as_str).collect();
    let Some(picked) = app.dialog().file().add_filter(kind, &refs).blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| format!("Could not open: {e}"))?;
    read_limited(&path).map(|text| Some((path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), text)))
}

/// Project files the system asked the app to open, waiting for the page to collect them.
#[derive(Default)]
struct OpenedFiles(Mutex<Vec<PathBuf>>);

#[derive(serde::Serialize)]
struct OpenedFile {
    name: String,
    text: Option<String>,
    error: Option<String>,
}

/// Hands over the files the system asked to open, once each. The page cannot name a path here,
/// so it can only read files the user opened with the app.
#[tauri::command(async)]
fn take_opened_files(opened: tauri::State<'_, OpenedFiles>) -> Vec<OpenedFile> {
    let paths = std::mem::take(&mut *opened.0.lock().unwrap_or_else(|e| e.into_inner()));
    paths
        .iter()
        .map(|path| {
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            match read_limited(path) {
                Ok(text) => OpenedFile { name, text: Some(text), error: None },
                Err(e) => OpenedFile { name, text: None, error: Some(e) },
            }
        })
        .collect()
}

/// Windows and Linux pass double-clicked files as command-line arguments. Options are skipped.
/// Names without a folder are looked for in `folder`, where the app was started.
#[cfg_attr(target_os = "macos", allow(dead_code))]
fn files_from_args(args: impl Iterator<Item = std::ffi::OsString>, folder: &Path) -> Vec<PathBuf> {
    args.skip(1).map(|a| folder.join(a)).filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("graphling"))).collect()
}

/// Keeps the files for the page to collect and tells it they are there. At launch the page is
/// not listening yet; it collects them when it is ready.
fn hand_over(app: &tauri::AppHandle, paths: Vec<PathBuf>) {
    app.state::<OpenedFiles>().0.lock().unwrap_or_else(|e| e.into_inner()).extend(paths);
    let _ = app.emit("files-opened", ());
}

fn read_limited(path: &std::path::Path) -> Result<String, String> {
    let size = fs::metadata(path).map_err(|e| format!("Could not open {}: {e}", path.display()))?.len();
    if size > MAX_OPEN_BYTES {
        return Err(format!("{} is too large to open ({} MB).", path.display(), size / 1_048_576));
    }
    fs::read_to_string(path).map_err(|e| format!("Could not open {}: {e}", path.display()))
}

/// File extensions are letters and digits only.
fn clean_ext(ext: &str) -> Result<String, String> {
    if !ext.is_empty() && ext.len() <= 12 && ext.chars().all(|c| c.is_ascii_alphanumeric()) {
        Ok(ext.to_string())
    } else {
        Err(format!("Unsupported file type: {ext}"))
    }
}

/// The suggested file name keeps no folder parts, so it cannot point the dialog elsewhere.
fn clean_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let base: String = base.chars().filter(|c| !c.is_control() && *c != ':').collect();
    if base.trim().is_empty() || base == "." || base == ".." { "Untitled".into() } else { base }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // On a Mac, files arrive as an Opened event instead (below), at launch and while running.
    #[cfg(target_os = "macos")]
    let opened = OpenedFiles::default();
    #[cfg(not(target_os = "macos"))]
    let opened = OpenedFiles(Mutex::new(files_from_args(std::env::args_os(), &std::env::current_dir().unwrap_or_default())));

    let builder = tauri::Builder::default();
    // On Windows and Linux, double-clicking a second project starts the app again. That copy hands
    // its file to the window already open, which shows it in a new tab, and quits.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
        hand_over(app, files_from_args(args.into_iter().map(Into::into), Path::new(&folder)));
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));

    builder
        .manage(opened)
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_file, open_text_file, take_opened_files, copy_graph])
        .build(tauri::generate_context!())
        .expect("error while running the Graphling desktop app")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                hand_over(_app, urls.iter().filter_map(|u| u.to_file_path().ok()).collect());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suggested_names_cannot_leave_the_folder() {
        assert_eq!(clean_name("../../etc/passwd"), "passwd");
        assert_eq!(clean_name("C:\\Windows\\evil.graphling"), "evil.graphling");
        assert_eq!(clean_name(".."), "Untitled");
        assert_eq!(clean_name("Graph 1.pdf"), "Graph 1.pdf");
    }

    #[test]
    fn extensions_are_plain() {
        assert!(clean_ext("graphling").is_ok());
        assert!(clean_ext("../x").is_err());
        assert!(clean_ext("").is_err());
    }

    #[test]
    fn double_clicked_files_come_from_the_arguments() {
        let args = ["graphling-desktop", "--flag", "/data/My figure.graphling", "C.GRAPHLING", "notes.txt"];
        let files = files_from_args(args.iter().map(std::ffi::OsString::from), Path::new("/home/me"));
        assert_eq!(files, [PathBuf::from("/data/My figure.graphling"), PathBuf::from("/home/me/C.GRAPHLING")]);
    }

    #[test]
    fn reads_small_files_only() {
        let path = std::env::temp_dir().join("graphling-desktop-test.txt");
        fs::write(&path, b"hello").unwrap();
        assert_eq!(read_limited(&path).unwrap(), "hello");
        let _ = fs::remove_file(path);
    }
}
