use anyhow::{bail, Context, Result};
use std::{env, fs, io};

fn main() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    let [path] = args.as_slice() else {
        bail!("Usage: easyqecc-boris REQUEST.json");
    };
    let request = fs::read(path).with_context(|| format!("Reading {path}"))?;
    let report = easyqecc_boris::run(serde_json::from_slice(&request)?)?;
    serde_json::to_writer_pretty(io::stdout().lock(), &report)?;
    println!();
    Ok(())
}
