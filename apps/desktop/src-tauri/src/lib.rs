//! Thin native shell around the web app: native save/open dialogs come from the
//! dialog plugin, and these two commands read and write the chosen files.

use std::fs;

use clipboard_rs::{Clipboard, ClipboardContent, ClipboardContext};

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
/// did not pick. Returns false if the user cancels.
#[tauri::command(async)]
fn save_file(app: tauri::AppHandle, name: String, ext: String, kind: String, data: Vec<u8>) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    let ext = clean_ext(&ext)?;
    let Some(picked) = app.dialog().file().set_file_name(clean_name(&name)).add_filter(kind, &[ext.as_str()]).blocking_save_file() else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|e| format!("Could not save: {e}"))?;
    fs::write(&path, data).map_err(|e| format!("Could not save {}: {e}", path.display()))?;
    Ok(true)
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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_file, open_text_file, copy_graph])
        .run(tauri::generate_context!())
        .expect("error while running the Graphling desktop app");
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
    fn reads_small_files_only() {
        let path = std::env::temp_dir().join("graphling-desktop-test.txt");
        fs::write(&path, b"hello").unwrap();
        assert_eq!(read_limited(&path).unwrap(), "hello");
        let _ = fs::remove_file(path);
    }
}
