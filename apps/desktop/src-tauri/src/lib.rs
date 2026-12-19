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

#[tauri::command]
fn write_file(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(&path, data).map_err(|e| format!("Could not save {path}: {e}"))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Could not open {path}: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![write_file, read_text_file, copy_graph])
        .run(tauri::generate_context!())
        .expect("error while running the Graphling desktop app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_back() {
        let dir = std::env::temp_dir().join("graphling-desktop-test.txt");
        let path = dir.to_string_lossy().to_string();
        write_file(path.clone(), b"hello".to_vec()).unwrap();
        assert_eq!(read_text_file(path.clone()).unwrap(), "hello");
        let _ = fs::remove_file(path);
    }
}
