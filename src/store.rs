use crate::model::{Task, identifier};
use anyhow::{Context, Result, ensure};
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{BufWriter, Write},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

pub fn json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T> {
    serde_json::from_slice::<crate::object::Object<T>>(
        &fs::read(path).with_context(|| format!("read {}", path.display()))?,
    )
    .map(|x| x.0)
    .with_context(|| format!("parse {}", path.display()))
}

pub struct Store {
    pub dir: PathBuf,
    _lock: File,
}

impl Store {
    pub fn open(existing: bool) -> Result<Self> {
        let dir = env::var_os("CENTER_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| ".center".into());
        // Remove trailing separators and dot components before creation and
        // lstat. Otherwise a trailing slash can hide a final symlink.
        ensure!(
            !existing || dir.is_dir(),
            "workspace does not exist: {}",
            dir.display()
        );
        Self::at(dir)
    }
    pub fn at(dir: PathBuf) -> Result<Self> {
        let dir: PathBuf = dir.components().collect();
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.recursive(true).create(&dir)?;
        ensure!(
            dir.symlink_metadata()?.is_dir(),
            "use a real, private state directory"
        );
        let lock_path = dir.join(".lock");
        ensure!(!lock_path.is_symlink(), "invalid lock file");
        let lock = OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join(".lock"))?;
        lock.lock()?;
        Ok(Self { dir, _lock: lock })
    }

    pub fn list(&self) -> Result<Vec<String>> {
        let mut names = Vec::new();
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            if let Some(id) = entry.file_name().to_string_lossy().strip_suffix(".json") {
                names.push(id.to_owned());
            }
        }
        names.sort();
        Ok(names)
    }

    pub fn load(&self, id: &str) -> Result<Task> {
        identifier(id)?;
        let path = self.dir.join(format!("{id}.json"));
        ensure!(
            path.symlink_metadata()
                .with_context(|| format!("open task {id}"))?
                .is_file(),
            "invalid task file"
        );
        let task: Task = json(&path)?;
        ensure!(task.spec.id == id, "task ID mismatch");
        Ok(task)
    }

    pub fn save(&self, task: &Task, new: bool) -> Result<()> {
        let path = self.dir.join(format!("{}.json", task.spec.id));
        let mut temp = NamedTempFile::new_in(&self.dir)?;
        {
            let mut writer = BufWriter::new(&mut temp);
            serde_json::to_writer_pretty(&mut writer, task)?;
            writer.write_all(b"\n")?;
            writer.flush()?;
        }
        temp.as_file().sync_all()?;
        if new {
            temp.persist_noclobber(&path)
                .context("create task without overwriting")?;
        } else {
            temp.persist(&path)?;
        }
        #[cfg(unix)]
        File::open(&self.dir)?.sync_all()?;
        Ok(())
    }
}
