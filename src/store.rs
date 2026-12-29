use crate::model::{Task, identifier};
use anyhow::{Context, Result, ensure};
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::Write,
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
        Self::decode_task(id, &self.task_bytes(id)?)
    }

    pub fn task_bytes(&self, id: &str) -> Result<Vec<u8>> {
        identifier(id)?;
        let path = self.dir.join(format!("{id}.json"));
        ensure!(
            path.symlink_metadata()
                .with_context(|| format!("open task {id}"))?
                .is_file(),
            "invalid task file"
        );
        Ok(fs::read(&path)?)
    }

    pub fn decode_task(id: &str, raw: &[u8]) -> Result<Task> {
        let task = serde_json::from_slice::<crate::object::Object<Task>>(raw)?.0;
        ensure!(task.spec.id == id, "task ID mismatch");
        Ok(task)
    }

    pub fn save(&self, task: &Task, new: bool) -> Result<()> {
        self.write_task(&task.spec.id, &Self::encode_task(task)?, new)
    }

    pub fn encode_task(task: &Task) -> Result<Vec<u8>> {
        let mut bytes = serde_json::to_vec_pretty(task)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    pub fn write_task(&self, id: &str, bytes: &[u8], new: bool) -> Result<()> {
        identifier(id)?;
        let path = self.dir.join(format!("{id}.json"));
        let mut temp = NamedTempFile::new_in(&self.dir)?;
        temp.write_all(bytes)?;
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
