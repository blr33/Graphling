//! Thin native shell around the web app: native save/open dialogs come from the
//! dialog plugin, and these two commands read and write the chosen files.

use std::fs;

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
        .invoke_handler(tauri::generate_handler![write_file, read_text_file])
        .run(tauri::generate_context!())
        .expect("error while running the Facet desktop app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_back() {
        let dir = std::env::temp_dir().join("facet-desktop-test.txt");
        let path = dir.to_string_lossy().to_string();
        write_file(path.clone(), b"hello".to_vec()).unwrap();
        assert_eq!(read_text_file(path.clone()).unwrap(), "hello");
        let _ = fs::remove_file(path);
    }
}
