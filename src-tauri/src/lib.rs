#[tauri::command]
fn open_github_page(url: tauri::Url) -> Result<(), String> {
    if url.origin().ascii_serialization() != "https://github.com"
        || !url.username().is_empty()
        || url.password().is_some()
        || !(url.path().starts_with("/GioMocchi03/music-bank/releases/")
            || url.path() == "/GioMocchi03/music-bank/issues/new")
    {
        return Err("URL GitHub non valido".into());
    }
    open::that_detached(url.as_str()).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_github_page])
        .run(tauri::generate_context!())
        .expect("Errore durante l'avvio di Music Bank");
}
