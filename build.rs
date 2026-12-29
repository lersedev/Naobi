use base64::{Engine, engine::general_purpose::STANDARD};
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        embed_resource::compile("scripts/icon.rc", embed_resource::NONE)
            .manifest_required()
            .unwrap();
    }
    println!("cargo:rerun-if-changed=scripts");
    println!(
        "cargo:rustc-env=NAOBI_LOGO={}",
        STANDARD.encode(std::fs::read("ui/logo.png").unwrap())
    );
    println!("cargo:rerun-if-changed=ui");
    let mut css = String::new();
    for (name, range) in [
        ("latin", "U+0-FF,U+2000-206F"),
        ("cyrillic", "U+400-52F"),
        ("latin-ext", "U+100-24F"),
    ] {
        let data = STANDARD.encode(std::fs::read(format!("ui/{name}.woff2")).unwrap());
        css += &format!(
            "@font-face{{font-family:Manrope;font-weight:200 800;src:url(data:font/woff2;base64,{data});unicode-range:{range}}}"
        );
    }
    std::fs::write(
        std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("fonts.css"),
        css,
    )
    .unwrap();
}
